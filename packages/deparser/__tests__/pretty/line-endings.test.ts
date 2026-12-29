import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadModule, parseSync } from 'libpg-query';

import { deparseSync, splitSqlLines } from '../../src';

const fixturePath = resolve(__dirname, '../../../../__fixtures__/generated/generated.json');

beforeAll(loadModule);

function linesEndingInSpace(sql: string, newline = '\n'): string[] {
  const output = deparseSync(parseSync(sql), { pretty: true, newline });
  return splitSqlLines(output, newline).filter(line => /[ \t]$/.test(line));
}

describe('pretty output line endings', () => {
  it.each([
    ['ALTER TABLE z ADD UNIQUE (k)', 'ALTER TABLE z\n  ADD\n    UNIQUE (k)'],
    ['ALTER TABLE z ADD CONSTRAINT c CHECK (k > 0)', 'ALTER TABLE z\n  ADD CONSTRAINT c\n    CHECK (k > 0)'],
    ['ALTER DOMAIN d ADD CHECK (value > 0)', 'ALTER DOMAIN d ADD\n  CHECK (value > 0)'],
    ['CREATE DOMAIN d AS int CHECK (value > 0)', 'CREATE DOMAIN d AS int\n  CHECK (value > 0)'],
    ['CREATE DOMAIN d AS int NOT NULL CHECK (value > 0)', 'CREATE DOMAIN d AS int NOT NULL\n  CHECK (value > 0)'],
    ['CREATE DOMAIN d AS int CHECK (value > 0) CHECK (value < 9)', 'CREATE DOMAIN d AS int\n  CHECK (value > 0)\n  CHECK (value < 9)'],
    ['CREATE TABLE p OF person_type (id PRIMARY KEY, UNIQUE (name))', 'CREATE TABLE p OF person_type (id PRIMARY KEY, UNIQUE (name))'],
    ['CREATE FOREIGN TABLE ft (c1 int, c2 date, UNIQUE (c2)) SERVER s', 'CREATE FOREIGN TABLE ft (c1 int, c2 date, UNIQUE (c2)) SERVER s'],
    ['CREATE TABLE c PARTITION OF p (a NOT NULL, CHECK (a > 0)) DEFAULT', 'CREATE TABLE c PARTITION OF p (a NOT NULL, CHECK (a > 0)) DEFAULT'],
  ])('%s', (sql, expected) => {
    expect(deparseSync(parseSync(sql), { pretty: true })).toBe(expected);
    expect(linesEndingInSpace(sql, '\r\n')).toEqual([]);
  });

  it('ends no fixture line with a space', () => {
    const fixtures: Record<string, string> = JSON.parse(readFileSync(fixturePath, 'utf-8'));
    const failures = Object.entries(fixtures)
      .filter(([, sql]) => linesEndingInSpace(sql).length > 0)
      .map(([name]) => name);

    expect(failures).toEqual([]);
  });
});
