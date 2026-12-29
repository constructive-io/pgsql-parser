import { loadModule, parseSync } from 'libpg-query';

import { deparseSync } from '../../src';
import { expectParseDeparse } from '../../test-utils';

beforeAll(loadModule);

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const compact = (tree: Parameters<typeof deparseSync>[0]) => deparseSync(tree, { pretty: false });

const insert = 'INSERT INTO t (a, b, c, d) VALUES (1, 2, 3, 4) ON CONFLICT (a) DO UPDATE SET';

describe('ON CONFLICT DO UPDATE assignments', () => {
  it.each([
    ['one multi-column assignment', '(b, c) = (SELECT 1, 2)'],
    ['two multi-column assignments', '(b, a) = (SELECT 1, 2), (c, d) = (SELECT 3, 4)'],
    ['two multi-column assignments from the same source', '(a, b) = (SELECT 1, 2), (c, d) = (SELECT 1, 2)'],
    ['a plain assignment before a multi-column one', 'a = 1, (b, c) = (SELECT 2, 3)'],
    ['a plain assignment after a multi-column one', '(b, c) = (SELECT 2, 3), a = excluded.a'],
    ['plain assignments around a multi-column one', 'a = 1, (b, c) = (SELECT 2, 3), d = 4'],
    ['a row source', '(b, c) = ROW(excluded.b, excluded.c)'],
  ])('keeps %s', async (_name, assignments) => {
    const sql = `${insert} ${assignments}`;

    expect(compact(parseSync(sql))).toBe(sql);
    expect(compact(parseSync(`UPDATE t SET ${assignments}`))).toBe(`UPDATE t SET ${assignments}`);
    await expectParseDeparse(sql, { pretty: false });
    await expectParseDeparse(sql, { pretty: true });
  });

  it('keeps each source when the assignments carry no locations', () => {
    const sql = `${insert} (a, b) = (SELECT 1, 2), (c, d) = (SELECT 1, 2)`;
    const tree = JSON.parse(JSON.stringify(parseSync(sql), (key, value) => (/location$/.test(key) ? undefined : value)));

    expect(compact(tree)).toBe(sql);
  });

  it('puts each assignment on its own line when pretty', () => {
    const sql = `${insert} a = 1, (b, c) = ROW(2, 3)`;

    expect(deparseSync(parseSync(sql), { pretty: true }).split('\n').slice(-3)).toEqual([
      '  (1, 2, 3, 4) ON CONFLICT (a) DO UPDATE SET',
      '  a = 1,',
      '  (b, c) = ROW(2, 3)',
    ]);
  });

  it.each([
    `${insert} (b, a) = (SELECT 1, 2), (c, d) = (SELECT 3, 4)`,
    `${insert} a = 1, (b, c) = (SELECT 2, 3)`,
    'UPDATE t SET (b, a) = (SELECT 1, 2), c = 3',
  ])('deparses a frozen tree: %s', sql => {
    const tree = deepFreeze(parseSync(sql));
    const before = JSON.stringify(tree);

    for (const pretty of [false, true]) {
      expect(parseSync(deparseSync(tree, { pretty })).stmts).toHaveLength(1);
    }
    expect(compact(tree)).toBe(sql);
    expect(JSON.stringify(tree)).toBe(before);
  });

  it.each([
    `${insert} (b[1:2], c.x) = (SELECT 2, 3)`,
    `${insert} a = 1, (b[1], c."X y") = ROW(2, 3)`,
    'UPDATE t SET a = 1, (b[1:2], c.x) = (SELECT 2, 3)',
  ])('keeps subscripts and field names of assigned columns: %s', sql => {
    expect(compact(parseSync(sql))).toBe(sql);
  });
});
