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

  it('never touches Redis or any cache: balances are validated only against PostgreSQL', () => {
    const offenders = sources
      .filter(({ code }) => /redis|ioredis|REDIS_CLIENT|cache/i.test(withoutComments(code)))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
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
