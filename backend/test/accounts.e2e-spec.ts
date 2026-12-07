import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountType, Currency } from '../src/modules/accounts/domain/account';
import { isValidAccountNumber } from '../src/modules/accounts/domain/account-number';
import { AccountEntity } from '../src/modules/accounts/infrastructure/account.entity';
import { AccountNumberGenerator } from '../src/modules/accounts/domain/ports';
import { SequenceAccountNumberGenerator } from '../src/modules/accounts/testing/in-memory-account.repository';
import { createApp, flushCache, resetDatabase } from './helpers/create-app';
import { graphql, type Session, signUp } from './helpers/graphql';

interface AccountView {
  id: string;
  accountNumber: string;
  name: string;
  type: string;
  currency: string;
  balance: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

const ACCOUNT_FIELDS = 'id accountNumber name type currency balance status createdAt updatedAt';
const MISSING_ID = '99999999-9999-4999-8999-999999999999';

describe('Accounts (GraphQL, real PostgreSQL)', () => {
  let app: INestApplication;
  let db: DataSource;
  let ana: Session;
  let bruno: Session;

  const create = (token: string, name: string, extra = 'type: SAVINGS') =>
    graphql<{ createAccount: AccountView }>(
      app,
      `mutation { createAccount(input: { name: ${JSON.stringify(name)}, ${extra} }) { ${ACCOUNT_FIELDS} } }`,
      token,
    );

  const openAccount = async (token: string, name: string, extra?: string): Promise<AccountView> => {
    const response = await create(token, name, extra);
    const account = response.data?.createAccount;
    if (!account) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return account;
  };

  const setBalance = (accountId: string, cents: string) =>
    db.query('UPDATE accounts SET balance = $1 WHERE id = $2', [cents, accountId]);

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DataSource);
    // The two users are registered ONCE per file: /auth/register is rate limited per IP
    // (max 100 per minute), and registering both for every one of ~100 tests would trip it.
    await resetDatabase(app);
    ana = await signUp(app, 'ana@example.com', 'Ana Pérez');
    bruno = await signUp(app, 'bruno@example.com', 'Bruno Díaz');
  });

  beforeEach(async () => {
    // Every test starts without accounts; the users stay.
    // CASCADE: ledger entries reference accounts (TRUNCATE is not blocked by the append-only trigger).
    await db.query('TRUNCATE TABLE accounts CASCADE');
    await flushCache(app); // raw SQL bypasses the cache invalidation: start every test cold
  });

  afterAll(async () => {
    await app.close();
  });

  describe('createAccount', () => {
    it('opens an account with zero balance, ACTIVE status, DOP by default and a valid number', async () => {
      const response = await create(ana.accessToken, '  Emergency fund  ');

      expect(response.errors).toBeUndefined();
      const account = response.data?.createAccount as AccountView;
      expect(account).toMatchObject({
        name: 'Emergency fund', // trimmed
        type: 'SAVINGS',
        currency: 'DOP',
        balance: '0.00',
        status: 'ACTIVE',
      });
      expect(isValidAccountNumber(account.accountNumber)).toBe(true);
      expect(account.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(Object.keys(account).sort()).toEqual(ACCOUNT_FIELDS.split(' ').sort());
    });

    it('accepts an explicit currency and type', async () => {
      const account = await openAccount(
        ana.accessToken,
        'Dollars',
        'type: CHECKING, currency: USD',
      );

      expect(account).toMatchObject({ type: 'CHECKING', currency: 'USD' });
    });

    it('stores the owner from the JWT, never from the input', async () => {
      const account = await openAccount(ana.accessToken, 'Mine');

      const rows: { user_id: string; balance: string }[] = await db.query(
        'SELECT user_id, balance FROM accounts WHERE id = $1',
        [account.id],
      );
      expect(rows).toEqual([{ user_id: ana.user.id, balance: '0' }]);
    });

    it('rejects an input that tries to choose the owner (there is no userId field)', async () => {
      const response = await graphql(
        app,
        `mutation { createAccount(input: { name: "Hijack", type: SAVINGS, userId: "${bruno.user.id}" }) { id } }`,
        ana.accessToken,
      );

      expect(response.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');
      expect(response.errors?.[0]?.message).toMatch(/userId/);
      const rows: { count: string }[] = await db.query('SELECT count(*) FROM accounts');
      expect(rows[0]?.count).toBe('0');
    });

    it.each([
      ['a blank name', 'name: "     ", type: SAVINGS'],
      ['an empty name', 'name: "", type: SAVINGS'],
      ['a name over 60 characters', `name: "${'x'.repeat(61)}", type: SAVINGS`],
    ])('rejects %s with a validation error and creates nothing', async (_label, input) => {
      const response = await graphql(
        app,
        `mutation { createAccount(input: { ${input} }) { id } }`,
        ana.accessToken,
      );

      expect(response.errors?.[0]?.extensions?.code).toBe('BAD_REQUEST');
      const rows: { count: string }[] = await db.query('SELECT count(*) FROM accounts');
      expect(rows[0]?.count).toBe('0');
    });

    it.each([
      ['an unknown account type', 'name: "A", type: CREDIT_CARD'],
      ['an unsupported currency', 'name: "A", type: SAVINGS, currency: EUR'],
      ['a lowercase enum', 'name: "A", type: savings'],
      ['a client-supplied balance', 'name: "A", type: SAVINGS, balance: "1000000.00"'],
    ])('rejects %s at the GraphQL layer', async (_label, input) => {
      const response = await graphql(
        app,
        `mutation { createAccount(input: { ${input} }) { id } }`,
        ana.accessToken,
      );

      expect(response.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');
    });

    it('creates 20 accounts concurrently for one user, all with distinct numbers', async () => {
      const results = await Promise.all(
        Array.from({ length: 20 }, (_unused, index) =>
          openAccount(ana.accessToken, `Account ${index}`),
        ),
      );

      expect(new Set(results.map((account) => account.accountNumber)).size).toBe(20);
      const rows: { count: string }[] = await db.query(
        'SELECT count(*) FROM accounts WHERE user_id = $1',
        [ana.user.id],
      );
      expect(rows[0]?.count).toBe('20');
    });

    it('draws another account number when the first one collides with an existing account', async () => {
      const existing = await openAccount(ana.accessToken, 'Existing');
      const generator = new SequenceAccountNumberGenerator([
        existing.accountNumber, // collides on the UNIQUE constraint
        '700000000001',
      ]);
      const colliding = await createApp((builder) =>
        builder.overrideProvider(AccountNumberGenerator).useValue(generator),
      );

      const response = await graphql<{ createAccount: AccountView }>(
        colliding,
        `
          mutation {
            createAccount(input: { name: "Second", type: SAVINGS }) {
              accountNumber
            }
          }
        `,
        bruno.accessToken,
      );

      expect(response.errors).toBeUndefined();
      expect(response.data?.createAccount.accountNumber).toBe('700000000001');
      expect(generator.calls).toBe(2);
      await colliding.close();
    });
  });

  describe('accounts (list)', () => {
    it('lists only the caller’s accounts, oldest first', async () => {
      const first = await openAccount(ana.accessToken, 'First');
      await openAccount(bruno.accessToken, 'Bruno’s account');
      const second = await openAccount(ana.accessToken, 'Second', 'type: CHECKING');

      const asAna = await graphql<{ accounts: AccountView[] }>(
        app,
        `{ accounts { ${ACCOUNT_FIELDS} } }`,
        ana.accessToken,
      );

      expect(asAna.data?.accounts.map((account) => account.id)).toEqual([first.id, second.id]);
    });

    it('returns an empty list for a user with no accounts', async () => {
      await openAccount(ana.accessToken, 'Only Ana');

      const asBruno = await graphql<{ accounts: AccountView[] }>(
        app,
        '{ accounts { id } }',
        bruno.accessToken,
      );

      expect(asBruno.errors).toBeUndefined();
      expect(asBruno.data?.accounts).toEqual([]);
    });
  });

  describe('account(id) and accountBalance(accountId): ownership isolation', () => {
    let anasAccount: AccountView;

    beforeEach(async () => {
      anasAccount = await openAccount(ana.accessToken, 'Ana private');
    });

    it('returns the owner their account and balance', async () => {
      const detail = await graphql<{ account: AccountView }>(
        app,
        `{ account(id: "${anasAccount.id}") { ${ACCOUNT_FIELDS} } }`,
        ana.accessToken,
      );
      const balance = await graphql<{ accountBalance: Record<string, string> }>(
        app,
        `{ accountBalance(accountId: "${anasAccount.id}") { accountId balance currency } }`,
        ana.accessToken,
      );

      expect(detail.data?.account).toEqual(anasAccount);
      expect(balance.data?.accountBalance).toEqual({
        accountId: anasAccount.id,
        balance: '0.00',
        currency: 'DOP',
      });
    });

    it('answers NOT_FOUND to another user asking for the detail', async () => {
      const response = await graphql(
        app,
        `{ account(id: "${anasAccount.id}") { id name } }`,
        bruno.accessToken,
      );

      expect(response.data).toBeNull();
      expect(response.errors?.[0]).toMatchObject({
        message: 'Account not found',
        extensions: { code: 'NOT_FOUND' },
      });
    });

    it('answers NOT_FOUND to another user asking for the balance', async () => {
      const response = await graphql(
        app,
        `{ accountBalance(accountId: "${anasAccount.id}") { balance } }`,
        bruno.accessToken,
      );

      expect(response.data).toBeNull();
      expect(response.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    });

    it('gives the exact same answer for a foreign account and for one that does not exist', async () => {
      const foreign = await graphql(
        app,
        `{ account(id: "${anasAccount.id}") { id } }`,
        bruno.accessToken,
      );
      const missing = await graphql(
        app,
        `{ account(id: "${MISSING_ID}") { id } }`,
        bruno.accessToken,
      );

      expect(missing.errors?.[0]?.message).toBe(foreign.errors?.[0]?.message);
      expect(missing.errors?.[0]?.extensions?.code).toBe(foreign.errors?.[0]?.extensions?.code);
    });

    it.each([['not-a-uuid'], ['123'], ["1' OR '1'='1"], ['00000000-0000-0000-0000-00000000000Z']])(
      'rejects the malformed id %j with a client error, never an internal/SQL error',
      async (id) => {
        const detail = await graphql(
          app,
          `{ account(id: ${JSON.stringify(id)}) { id } }`,
          ana.accessToken,
        );
        const balance = await graphql(
          app,
          `{ accountBalance(accountId: ${JSON.stringify(id)}) { balance } }`,
          ana.accessToken,
        );

        for (const response of [detail, balance]) {
          expect(response.errors?.[0]?.extensions?.code).toBe('BAD_REQUEST');
          expect(JSON.stringify(response)).not.toMatch(
            /INTERNAL_SERVER_ERROR|invalid input syntax/i,
          );
        }
      },
    );

    it('never leaks the owner: the schema has no owner field and the id cannot be forced', async () => {
      const probe = await graphql(
        app,
        `{ account(id: "${anasAccount.id}") { id userId ownerId } }`,
        ana.accessToken,
      );

      expect(probe.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');
    });
  });

  describe('authentication', () => {
    it.each([
      ['createAccount', 'mutation { createAccount(input: { name: "X", type: SAVINGS }) { id } }'],
      ['accounts', '{ accounts { id } }'],
      ['account', `{ account(id: "${MISSING_ID}") { id } }`],
      ['accountBalance', `{ accountBalance(accountId: "${MISSING_ID}") { balance } }`],
    ])('%s requires a valid token', async (_operation, query) => {
      const withoutToken = await graphql(app, query);
      const withGarbage = await graphql(app, query, 'not.a.jwt');

      expect(withoutToken.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
      expect(withGarbage.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('monetary precision, end to end (balance is BIGINT cents -> exact decimal string)', () => {
    it.each([
      ['0', '0.00'],
      ['1', '0.01'],
      ['5', '0.05'],
      ['100', '1.00'],
      ['150025', '1500.25'],
      ['9007199254740993', '90071992547409.93'], // 2^53 + 1 cents: a JS number would round it
      ['123456789012345678', '1234567890123456.78'],
      ['9223372036854775807', '92233720368547758.07'], // BIGINT maximum
    ])('%s cents is served as "%s", exactly', async (cents, expected) => {
      const account = await openAccount(ana.accessToken, 'Precise');
      await setBalance(account.id, cents);

      const detail = await graphql<{ account: AccountView }>(
        app,
        `{ account(id: "${account.id}") { balance } }`,
        ana.accessToken,
      );
      const balance = await graphql<{ accountBalance: { balance: string } }>(
        app,
        `{ accountBalance(accountId: "${account.id}") { balance } }`,
        ana.accessToken,
      );

      expect(detail.data?.account.balance).toBe(expected);
      expect(balance.data?.accountBalance.balance).toBe(expected);
    });

    it('exposes money as a String in the schema, never as Float', async () => {
      const introspection = await graphql<{
        account: { fields: { name: string; type: { kind: string; ofType: { name: string } } }[] };
        balance: { fields: { name: string; type: { kind: string; ofType: { name: string } } }[] };
      }>(
        app,
        `
          {
            account: __type(name: "Account") {
              fields {
                name
                type {
                  kind
                  ofType {
                    name
                  }
                }
              }
            }
            balance: __type(name: "AccountBalance") {
              fields {
                name
                type {
                  kind
                  ofType {
                    name
                  }
                }
              }
            }
          }
        `,
        ana.accessToken,
      );

      for (const type of [introspection.data?.account, introspection.data?.balance]) {
        const field = type?.fields.find((candidate) => candidate.name === 'balance');
        expect(field?.type).toEqual({ kind: 'NON_NULL', ofType: { name: 'String' } });
      }
    });
  });

  describe('database integrity (enforced by PostgreSQL itself, independent of the application)', () => {
    let accountId: string;

    beforeEach(async () => {
      accountId = (await openAccount(ana.accessToken, 'Guarded')).id;
    });

    it('refuses a negative balance (CK_accounts_balance_non_negative)', async () => {
      await expect(setBalance(accountId, '-1')).rejects.toMatchObject({
        driverError: { code: '23514', constraint: 'CK_accounts_balance_non_negative' },
      });
      const rows: { balance: string }[] = await db.query(
        'SELECT balance FROM accounts WHERE id = $1',
        [accountId],
      );
      expect(rows[0]?.balance).toBe('0');
    });

    it('refuses a balance above the BIGINT range instead of wrapping around', async () => {
      await expect(setBalance(accountId, '9223372036854775808')).rejects.toMatchObject({
        driverError: { code: '22003' }, // numeric_value_out_of_range
      });
    });

    it('refuses an account whose owner does not exist (FK_accounts_user_id)', async () => {
      await expect(
        db.query(
          `INSERT INTO accounts (user_id, account_number, name, type, currency)
           VALUES ($1, '800000000001', 'Orphan', 'SAVINGS', 'DOP')`,
          [MISSING_ID],
        ),
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
    });

    it('refuses a duplicate account number (UQ_accounts_account_number)', async () => {
      const rows: { account_number: string }[] = await db.query(
        'SELECT account_number FROM accounts WHERE id = $1',
        [accountId],
      );

      await expect(
        db.query(
          `INSERT INTO accounts (user_id, account_number, name, type, currency)
           VALUES ($1, $2, 'Clone', 'SAVINGS', 'DOP')`,
          [bruno.user.id, rows[0]?.account_number],
        ),
      ).rejects.toMatchObject({
        driverError: { code: '23505', constraint: 'UQ_accounts_account_number' },
      });
    });

    it('refuses to delete a user that still owns accounts (ON DELETE RESTRICT)', async () => {
      await expect(
        db.query('DELETE FROM users WHERE id = $1', [ana.user.id]),
      ).rejects.toMatchObject({
        driverError: { code: '23503' },
      });
      const rows: { count: string }[] = await db.query('SELECT count(*) FROM accounts');
      expect(rows[0]?.count).toBe('1');
    });

    it('refuses an unknown account type or status', async () => {
      await expect(
        db.query(
          `INSERT INTO accounts (user_id, account_number, name, type, currency)
           VALUES ($1, '800000000002', 'Bad type', 'CREDIT_CARD', 'DOP')`,
          [ana.user.id],
        ),
      ).rejects.toMatchObject({ driverError: { code: '22P02' } });
    });
  });

  describe('format CHECK constraints: PostgreSQL itself refuses invalid values and accepts valid ones', () => {
    interface RawAccount {
      accountNumber?: string;
      name?: string;
      currency?: string;
    }

    /** Inserts straight into PostgreSQL, bypassing every application rule. Only ONE field is invalid per test. */
    const insertRaw = ({
      accountNumber = '100000000001',
      name = 'Valid name',
      currency = 'DOP',
    }: RawAccount) =>
      db.query(
        `INSERT INTO accounts (user_id, account_number, name, type, currency)
         VALUES ($1, $2, $3, 'SAVINGS', $4)`,
        [ana.user.id, accountNumber, name, currency],
      );

    const rejectedBy = (constraint: string) => ({ driverError: { code: '23514', constraint } });

    const countAccounts = async (): Promise<string | undefined> => {
      const rows: { count: string }[] = await db.query('SELECT count(*) FROM accounts');
      return rows[0]?.count;
    };

    describe('currency: only DOP and USD (CK_accounts_currency_supported)', () => {
      it.each([['DOP'], ['USD']])('accepts %s', async (currency) => {
        await insertRaw({ currency });

        expect(await countAccounts()).toBe('1');
      });

      it.each([
        ['an unsupported ISO code', 'EUR'],
        ['an unknown code', 'XYZ'],
        ['lowercase', 'dop'],
        ['mixed case', 'Usd'],
        ['a one-letter code', 'D'],
        ['a leading space', ' DO'],
        ['a trailing space inside the three characters', 'DO '],
        ['digits', '840'],
        ['an empty string', ''],
      ])('rejects %s (%j)', async (_label, currency) => {
        await expect(insertRaw({ currency })).rejects.toMatchObject(
          rejectedBy('CK_accounts_currency_supported'),
        );
        expect(await countAccounts()).toBe('0');
      });

      it('rejects a value longer than the column (char(3)) before any CHECK applies', async () => {
        await expect(insertRaw({ currency: 'DOPX' })).rejects.toMatchObject({
          driverError: { code: '22001' },
        });
      });

      it('refuses to switch an existing account to an unsupported currency', async () => {
        await insertRaw({});

        await expect(db.query(`UPDATE accounts SET currency = 'EUR'`)).rejects.toMatchObject(
          rejectedBy('CK_accounts_currency_supported'),
        );
      });
    });

    describe('account number: exactly 12 digits, first one not zero (CK_accounts_account_number_format)', () => {
      it.each([
        ['the smallest valid number', '100000000000'],
        ['the largest valid number', '999999999999'],
        ['a typical number', '123456789012'],
        ['a number ending in zeros', '500000000000'],
      ])('accepts %s (%s)', async (_label, accountNumber) => {
        await insertRaw({ accountNumber });

        expect(await countAccounts()).toBe('1');
      });

      it.each([
        ['a leading zero', '012345678901'],
        ['all zeros', '000000000000'],
        ['11 digits', '12345678901'],
        ['an empty string', ''],
        ['a single digit', '1'],
        ['letters', 'abcdefghijkl'],
        ['a trailing letter', '12345678901a'],
        ['an embedded space', '1234 5678901'],
        ['a leading space', ' 12345678901'],
        ['a trailing space', '12345678901 '],
        ['a dash', '12345-678901'],
        ['a plus sign', '+12345678901'],
        ['a non-ASCII digit', '١٢٣٤٥٦٧٨٩٠١٢'],
        ['an injection-looking value (12 characters)', "1' OR '1'='1"],
      ])('rejects %s (%j)', async (_label, accountNumber) => {
        await expect(insertRaw({ accountNumber })).rejects.toMatchObject(
          rejectedBy('CK_accounts_account_number_format'),
        );
        expect(await countAccounts()).toBe('0');
      });

      it.each([
        ['13 digits', '1234567890123'],
        ['a trailing newline', '123456789012\n'],
      ])('rejects %s (longer than the 12-character column)', async (_label, accountNumber) => {
        await expect(insertRaw({ accountNumber })).rejects.toMatchObject({
          driverError: { code: '22001' },
        });
      });

      it('accepts the number the application generates (format check only; Luhn stays in the app)', async () => {
        const account = await openAccount(ana.accessToken, 'Generated');

        expect(account.accountNumber).toMatch(/^[1-9][0-9]{11}$/);
      });
    });

    describe('name: not empty, not only whitespace (CK_accounts_name_not_blank)', () => {
      it.each([
        ['a single character', 'A'],
        ['surrounding spaces around text', '  a  '],
        ['accents and eñe', 'Cuenta ñandú'],
        ['emoji', '💰'],
        ['the maximum length (60)', 'x'.repeat(60)],
        ['a dot', '.'],
        ['a zero', '0'],
      ])('accepts %s', async (_label, name) => {
        await insertRaw({ name });

        expect(await countAccounts()).toBe('1');
      });

      it.each([
        ['an empty string', ''],
        ['one space', ' '],
        ['many spaces', '          '],
        ['a tab', '\t'],
        ['a newline', '\n'],
        ['a carriage return', '\r'],
        ['mixed whitespace', ' \t\r\n '],
      ])('rejects %s (%j)', async (_label, name) => {
        await expect(insertRaw({ name })).rejects.toMatchObject(
          rejectedBy('CK_accounts_name_not_blank'),
        );
        expect(await countAccounts()).toBe('0');
      });

      it('rejects a name over 60 characters (varchar(60))', async () => {
        await expect(insertRaw({ name: 'x'.repeat(61) })).rejects.toMatchObject({
          driverError: { code: '22001' },
        });
      });

      it('refuses to blank out the name of an existing account', async () => {
        await insertRaw({});

        await expect(db.query(`UPDATE accounts SET name = '   '`)).rejects.toMatchObject(
          rejectedBy('CK_accounts_name_not_blank'),
        );
      });
    });

    it('the application path still works end to end with every constraint in place', async () => {
      const account = await openAccount(
        ana.accessToken,
        'Everything valid',
        'type: CHECKING, currency: USD',
      );

      expect(account).toMatchObject({ currency: 'USD', balance: '0.00' });
    });
  });

  describe('monetary columns through the real ORM: numbers are refused, bigint is exact', () => {
    const insertWithBalance = (balance: unknown) =>
      db.getRepository(AccountEntity).save(
        db.getRepository(AccountEntity).create({
          userId: ana.user.id,
          accountNumber: '300000000001',
          name: 'ORM write',
          type: AccountType.SAVINGS,
          currency: Currency.DOP,
          balance: balance as bigint,
        }),
      );

    it('persists a bigint balance exactly, even above 2^53', async () => {
      const saved = await insertWithBalance(9_007_199_254_740_993n);

      const rows: { balance: string }[] = await db.query(
        'SELECT balance FROM accounts WHERE id = $1',
        [saved.id],
      );
      expect(rows[0]?.balance).toBe('9007199254740993');
    });

    it.each([
      ['an integer number', 500],
      ['a fractional number', 0.1 + 0.2],
      ['a number above 2^53', 2 ** 60],
      ['a numeric string', '500'],
    ])('refuses %s and persists nothing', async (_label, balance) => {
      await expect(insertWithBalance(balance)).rejects.toThrow(TypeError);

      const rows: { count: string }[] = await db.query('SELECT count(*) FROM accounts');
      expect(rows[0]?.count).toBe('0');
    });
  });
});
