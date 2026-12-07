import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every production source file of the ledger module (specs and test doubles excluded). */
function ledgerSources(directory = __dirname): { file: string; code: string }[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === 'testing' ? [] : ledgerSources(path);
    }
    return name.endsWith('.ts') && !name.endsWith('.spec.ts')
      ? [
          {
            file: path.slice(__dirname.length + 1).replace(/\\/g, '/'), // same on Windows and Linux
            code: readFileSync(path, 'utf8'),
          },
        ]
      : [];
  });
}

/** Comments may legitimately mention the words these guards look for. */
const withoutComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('ledger architecture guards', () => {
  const sources = ledgerSources();

  it('finds the module sources (the guards below are not vacuous)', () => {
    expect(sources.length).toBeGreaterThanOrEqual(12);
  });

  /** The code that DECIDES money: business rules, the record use case and the locked transaction. */
  const decidesMoney = ({ file }: { file: string }): boolean =>
    file.startsWith('domain/') ||
    file === 'application/record-transaction.use-case.ts' ||
    file === 'infrastructure/typeorm-ledger.unit-of-work.ts';
  const CACHE_API = /redis|ioredis|REDIS_CLIENT|CacheService|getOrLoad|cacheKeys|cache\.service/i;

  it('the code that decides money never reads Redis or any cache: balances come only from PostgreSQL', () => {
    const offenders = sources
      .filter(decidesMoney)
      .filter(({ code }) => CACHE_API.test(withoutComments(code)))
      .map(({ file }) => file);

    expect(sources.filter(decidesMoney).length).toBeGreaterThanOrEqual(6); // not vacuous
    expect(offenders).toEqual([]);
  });

  it('the write path only ever TELLS the cache something changed, through one write-only port', () => {
    const useCase = sources.find(
      ({ file }) => file === 'application/record-transaction.use-case.ts',
    );
    const port = sources.find(({ file }) => file === 'domain/ports.ts');

    expect(useCase?.code).toMatch(/this\.caches\.entryRecorded\(/);
    expect(useCase?.code).not.toMatch(/getOrLoad|\.get\(|\.read\(/);
    // The invalidator port has exactly one method and it returns nothing: it cannot be used to read.
    const invalidator = /abstract class LedgerCacheInvalidator \{([\s\S]*?)\n\}/.exec(
      port?.code ?? '',
    );
    expect(invalidator?.[1]?.match(/abstract /g)).toHaveLength(1);
    expect(invalidator?.[1]).toMatch(
      /entryRecorded\(ownerId: string, accountId: string\): Promise<void>/,
    );
  });

  it('invalidates only after the unit of work has returned (post-commit), never inside it', () => {
    const useCase = sources.find(
      ({ file }) => file === 'application/record-transaction.use-case.ts',
    );
    const code = withoutComments(useCase?.code ?? '');

    // The call is outside the callback passed to unitOfWork.run: it comes after `applyWithRetry`.
    const executeBody = /async execute\([\s\S]*?\n {2}\}\n/.exec(code)?.[0] ?? '';
    expect(executeBody.indexOf('applyWithRetry')).toBeGreaterThan(-1);
    expect(executeBody.indexOf('invalidateCaches')).toBeGreaterThan(
      executeBody.indexOf('applyWithRetry'),
    );
    const insideTransaction =
      /this\.unitOfWork\.run\(async \(session\) => \{[\s\S]*?\n {4}\}\);/.exec(code)?.[0] ?? '';
    expect(insideTransaction).not.toMatch(/entryRecorded|invalidat|caches/);
  });

  it('authorization is never served from a cache: the ownership lookups bypass it', () => {
    const readers = sources.filter(({ file }) =>
      /application\/(get-balance-summary|list-transactions)/.test(file),
    );

    for (const { code } of readers) {
      expect(withoutComments(code)).toMatch(/this\.accounts\.findByIdAndOwner\(/);
      expect(withoutComments(code)).not.toMatch(CACHE_API);
    }
  });

  it('contains no statement that edits or deletes a ledger entry (append-only)', () => {
    const forbidden = [
      /UPDATE\s+"?transactions"?/i,
      /DELETE\s+FROM\s+"?transactions"?/i,
      /\.\s*(delete|softDelete|remove|softRemove|upsert|clear)\s*\(/,
      /\.\s*update\s*\(\s*TransactionEntity/,
      /\.\s*(increment|decrement)\s*\(/,
    ];

    const offenders = sources.flatMap(({ file, code }) =>
      forbidden
        .filter((pattern) => pattern.test(withoutComments(code)))
        .map((pattern) => `${file}: ${pattern}`),
    );

    expect(offenders).toEqual([]);
  });

  it('only ever changes an account through the single, locked balance update', () => {
    const accountWrites = sources.flatMap(({ file, code }) =>
      [...withoutComments(code).matchAll(/\.update\(\s*AccountEntity/g)].map(() => file),
    );

    expect(accountWrites).toEqual(['infrastructure/typeorm-ledger.unit-of-work.ts']);
  });

  it('reads the account balance under a row lock (FOR UPDATE) before any write', () => {
    const unitOfWork = sources.find(({ file }) => file.endsWith('typeorm-ledger.unit-of-work.ts'));

    expect(unitOfWork?.code).toMatch(/lock:\s*\{\s*mode:\s*'pessimistic_write'\s*\}/);
  });
});
