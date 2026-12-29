import { loadModule, parseSync } from 'libpg-query';

import { deparseSync } from '../../src';

beforeAll(loadModule);

function editedTree(sql: string, field: string, original: string, value: string): ReturnType<typeof parseSync> {
  let edits = 0;
  const tree = JSON.parse(JSON.stringify(parseSync(sql), (key, current) => {
    if (key === field && current === original) {
      edits++;
      return value;
    }
    return current;
  }));
  expect(edits).toBe(1);
  return tree;
}

function editedSql(sql: string, field: string, original: string, value: string, pretty = false): string {
  return deparseSync(editedTree(sql, field, original, value), { pretty });
}

function expectRejected(sql: string, field: string, original: string, value: string, pretty = false): void {
  const tree = editedTree(sql, field, original, value);
  expect(() => deparseSync(tree, { pretty })).toThrow(Error);
}

describe('AST option names', () => {
  it.each([
    ['CREATE FUNCTION f() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$', 'language', 'LANGUAGE sql'],
    ['ALTER FUNCTION f() COST 10', 'cost', 'COST 10'],
    ['CREATE ROLE r LOGIN', 'canlogin', 'LOGIN'],
    ['ALTER ROLE r NOLOGIN', 'canlogin', 'NOLOGIN'],
    ['CREATE SEQUENCE s CACHE 2', 'cache', 'CACHE 2'],
    ['ALTER SEQUENCE s CACHE 2', 'cache', 'CACHE 2'],
    ['CREATE TABLE t (id int GENERATED ALWAYS AS IDENTITY (CACHE 2))', 'cache', 'CACHE 2'],
    ['ALTER TABLE t ALTER COLUMN id SET CACHE 2', 'cache', 'SET CACHE 2'],
    ["CREATE EXTENSION e VERSION '1'", 'new_version', "VERSION '1'"],
    ["ALTER EXTENSION e UPDATE TO '2'", 'new_version', "UPDATE TO '2'"],
  ])('%s', (sql, option, expected) => {
    expect(deparseSync(parseSync(sql))).toContain(expected);
    expectRejected(sql, 'defname', option, 'unrecognized "Xy');
  });

  it.each(['LOGGED', 'UNLOGGED'])('preserves identity sequence option %s', option => {
    const create = `CREATE TABLE t (id int GENERATED ALWAYS AS IDENTITY (${option}))`;
    const alter = `ALTER TABLE t ALTER COLUMN id SET ${option}`;

    expect(deparseSync(parseSync(create), { pretty: false })).toContain(`AS IDENTITY (${option})`);
    expect(deparseSync(parseSync(alter), { pretty: false })).toContain(`ALTER COLUMN id SET ${option}`);
  });
});

describe('AST keyword values', () => {
  const policy = 'CREATE POLICY p ON t FOR SELECT';
  const accessMethod = 'CREATE ACCESS METHOD m TYPE INDEX HANDLER h';
  const xml = 'SET XML OPTION DOCUMENT';
  const volatility = 'ALTER FUNCTION f() VOLATILE';

  it.each(['aLl', 'sElect', 'iNsert', 'uPdate', 'dElete'])('accepts policy command %s', value => {
    for (const pretty of [false, true]) {
      expect(editedSql(policy, 'cmd_name', 'select', value, pretty)).toContain(`FOR ${value.toUpperCase()}`);
    }
  });

  it.each([false, true])('rejects invalid policy commands (pretty: %s)', pretty => {
    for (const value of ['SELECT "Xy', '']) {
      expectRejected(policy, 'cmd_name', 'select', value, pretty);
    }
  });

  it.each([['i', 'INDEX'], ['t', 'TABLE']])('maps access method type %s to %s', (value, keyword) => {
    expect(editedSql(accessMethod, 'amtype', 'i', value)).toContain(`TYPE ${keyword}`);
  });

  it.each(['i "Xy', ''])('rejects access method type %j', value => {
    expectRejected(accessMethod, 'amtype', 'i', value);
  });

  it.each(['dOcument', 'cOntent'])('accepts XML option %s', value => {
    expect(editedSql(xml, 'sval', 'DOCUMENT', value)).toBe(`SET XML OPTION ${value.toUpperCase()}`);
  });

  it.each(['DOCUMENT "Xy', ''])('rejects XML option %j', value => {
    expectRejected(xml, 'sval', 'DOCUMENT', value);
  });

  describe.each([
    'SET TRANSACTION',
    'SET SESSION CHARACTERISTICS AS TRANSACTION',
    'BEGIN',
  ])('%s isolation levels', prefix => {
    const sql = `${prefix} ISOLATION LEVEL READ COMMITTED`;

    it.each(['rEad uNcommitted', 'rEad cOmmitted', 'rEpeatable rEad', 'sErializable'])('accepts %s', value => {
      expect(editedSql(sql, 'sval', 'read committed', value)).toBe(`${prefix} ISOLATION LEVEL ${value.toUpperCase()}`);
    });

    it.each(['READ COMMITTED "Xy', '', "READ 'COMMITTED'"])('rejects %j', value => {
      expectRejected(sql, 'sval', 'read committed', value);
    });
  });

  it.each(['iMmutable', 'sTable', 'vOlatile'])('accepts function volatility %s', value => {
    expect(editedSql(volatility, 'sval', 'volatile', value)).toBe(`ALTER FUNCTION f() ${value.toUpperCase()}`);
  });

  it.each(['VOLATILE "Xy', ''])('rejects function volatility %j', value => {
    expectRejected(volatility, 'sval', 'volatile', value);
  });
});

describe.each([
  ['CREATE OPERATOR "S".!! (FUNCTION = f, RIGHTARG = int)', '!!', 'CREATE OPERATOR "S".'],
  ['SELECT x FROM t ORDER BY x USING OPERATOR("S".<)', '<', 'USING OPERATOR("S".'],
  ['SELECT 1 OPERATOR("S".=) ANY (SELECT 1)', '=', 'OPERATOR("S".'],
  ['SELECT 1 OPERATOR("S".=) ALL (SELECT 1)', '=', 'OPERATOR("S".'],
  ['SELECT x FROM t ORDER BY x USING <', '<', 'USING '],
])('AST operator names: %s', (sql, original, prefix) => {
  it.each(['+', '-', '>=', '@-', '!!'])('accepts %s', value => {
    expect(editedSql(sql, 'sval', original, value)).toContain(prefix + value);
  });

  it.each(['', '!! "Xy', '= "Xy', 'a--b', 'a/*b', '@--', '@/*', '=-', '++'])('rejects %j', value => {
    expectRejected(sql, 'sval', original, value);
  });
});

describe('AST enum-like values', () => {
  it.each([
    ['CREATE TABLE t (a int GENERATED ALWAYS AS IDENTITY)', 'generated_when', 'a'],
    ['CREATE TABLE t (a int, b int GENERATED ALWAYS AS (a) STORED)', 'generated_when', 'a'],
    ['CREATE TABLE t (a int, b int GENERATED ALWAYS AS (a) STORED)', 'generated_kind', 's'],
    ['CREATE TABLE t (a int REFERENCES r (id) MATCH FULL)', 'fk_matchtype', 'f'],
    ['CREATE TABLE t (a int REFERENCES r (id) ON UPDATE CASCADE)', 'fk_upd_action', 'c'],
    ['CREATE TABLE t (a int REFERENCES r (id) ON DELETE SET NULL)', 'fk_del_action', 'n'],
    ['CREATE TABLE p1 PARTITION OF p FOR VALUES IN (1)', 'strategy', 'l'],
    ['ALTER TABLE p ATTACH PARTITION p1 FOR VALUES WITH (MODULUS 2, REMAINDER 0)', 'strategy', 'h'],
    ['CREATE TABLE t (a int) PARTITION BY LIST (a)', 'strategy', 'PARTITION_STRATEGY_LIST'],
    ['CREATE UNLOGGED TABLE t (a int)', 'relpersistence', 'u'],
    ['CREATE TEMPORARY VIEW v AS SELECT 1', 'relpersistence', 't'],
    ['CREATE TEMPORARY SEQUENCE s', 'relpersistence', 't'],
    ['CREATE TEMPORARY TABLE t AS SELECT 1', 'relpersistence', 't'],
    ['WITH c AS MATERIALIZED (SELECT 1) SELECT * FROM c', 'ctematerialized', 'CTEMaterializeAlways'],
    ['SELECT * FROM t FOR UPDATE NOWAIT', 'waitPolicy', 'LockWaitError'],
    [`SELECT JSON_SERIALIZE('1' RETURNING bytea FORMAT JSON ENCODING UTF8)`, 'encoding', 'JS_ENC_UTF8'],
    ['SET TRANSACTION READ ONLY', 'defname', 'transaction_read_only'],
    ['SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY', 'defname', 'transaction_read_only'],
    ['ALTER DEFAULT PRIVILEGES IN SCHEMA s GRANT SELECT ON TABLES TO r', 'defname', 'schemas'],
  ])('rejects an unknown value in %s (%s)', (sql, field, original) => {
    expect(editedSql(sql, field, original, original)).toBeTruthy();
    expectRejected(sql, field, original, 'zz');
  });
});

describe('AST enum-like values that are not strings', () => {
  it.each([
    ['CREATE UNLOGGED TABLE t (a int)', 'relpersistence', 'u'],
    ['CREATE TABLE t (a int REFERENCES r (id) ON UPDATE CASCADE)', 'fk_upd_action', 'c'],
    ['SELECT * FROM t FOR UPDATE NOWAIT', 'waitPolicy', 'LockWaitError'],
  ])('rejects a one-element array in %s (%s)', (sql, field, original) => {
    let edits = 0;
    const tree = JSON.parse(JSON.stringify(parseSync(sql), (key, current) => {
      if (key === field && current === original) {
        edits++;
        return [current];
      }
      return current;
    }));
    expect(edits).toBe(1);
    expect(() => deparseSync(tree)).toThrow(Error);
  });
});

describe('AST operator class items', () => {
  it.each([
    'ALTER OPERATOR FAMILY f USING btree ADD OPERATOR 1 < (int, int)',
    'CREATE OPERATOR CLASS c FOR TYPE int USING btree AS OPERATOR 1 <',
    'CREATE OPERATOR CLASS c FOR TYPE int USING btree AS OPERATOR 1 s.< (int, int) FOR ORDER BY f',
  ])('keeps the operator and rejects a non-operator name in %s', sql => {
    const deparsed = deparseSync(parseSync(sql));
    expect(deparseSync(parseSync(deparsed))).toBe(deparsed);
    expectRejected(sql, 'sval', '<', '< x');
  });
});

describe('relation persistence', () => {
  it.each([
    'CREATE UNLOGGED SEQUENCE s',
    'CREATE UNLOGGED TABLE t AS SELECT 1',
    'CREATE UNLOGGED MATERIALIZED VIEW m AS SELECT 1',
    'SELECT 1 INTO TEMPORARY t',
    'SELECT 1 INTO UNLOGGED t',
  ])('keeps the persistence keyword in %s', sql => {
    expect(deparseSync(parseSync(sql)).replace(/\s+/g, ' ')).toBe(sql);
  });
});

describe('AST sort and join values', () => {
  const sort = 'SELECT a FROM t ORDER BY a ASC NULLS FIRST';
  const index = 'CREATE INDEX i ON t (a ASC NULLS FIRST)';
  const join = 'SELECT * FROM a LEFT JOIN b ON true';

  it.each([
    ['SORTBY_DEFAULT', 'ORDER BY a NULLS FIRST'],
    ['SORTBY_ASC', 'ORDER BY a ASC NULLS FIRST'],
    ['SORTBY_DESC', 'ORDER BY a DESC NULLS FIRST'],
  ])('maps sort direction %s', (value, expected) => {
    expect(editedSql(sort, 'sortby_dir', 'SORTBY_ASC', value)).toContain(expected);
  });

  it.each([
    ['SORTBY_NULLS_DEFAULT', 'ORDER BY a ASC'],
    ['SORTBY_NULLS_FIRST', 'ORDER BY a ASC NULLS FIRST'],
    ['SORTBY_NULLS_LAST', 'ORDER BY a ASC NULLS LAST'],
  ])('maps nulls order %s', (value, expected) => {
    expect(editedSql(sort, 'sortby_nulls', 'SORTBY_NULLS_FIRST', value)).toMatch(new RegExp(`${expected}$`));
  });

  it.each([
    ['SORTBY_DEFAULT', '(a NULLS FIRST)'],
    ['SORTBY_ASC', '(a ASC NULLS FIRST)'],
    ['SORTBY_DESC', '(a DESC NULLS FIRST)'],
  ])('maps index ordering %s', (value, expected) => {
    expect(editedSql(index, 'ordering', 'SORTBY_ASC', value)).toContain(expected);
  });

  it.each([
    ['JOIN_INNER', 'FROM a JOIN b ON true'],
    ['JOIN_LEFT', 'FROM a LEFT JOIN b ON true'],
    ['JOIN_FULL', 'FROM a FULL JOIN b ON true'],
    ['JOIN_RIGHT', 'FROM a RIGHT JOIN b ON true'],
  ])('maps join type %s', (value, expected) => {
    expect(editedSql(join, 'jointype', 'JOIN_LEFT', value)).toContain(expected);
  });

  it.each([false, true])('rejects unknown values (pretty: %s)', pretty => {
    for (const value of ['SORTBY_DOWN', 'DESC', 'SORTBY_USING', '']) {
      expectRejected(sort, 'sortby_dir', 'SORTBY_ASC', value, pretty);
    }
    for (const value of ['SORTBY_NULLS_MIDDLE', 'NULLS LAST', '']) {
      expectRejected(sort, 'sortby_nulls', 'SORTBY_NULLS_FIRST', value, pretty);
    }
    for (const value of ['SORTBY_DOWN', 'SORTBY_USING', '']) {
      expectRejected(index, 'ordering', 'SORTBY_ASC', value, pretty);
    }
    for (const value of ['SORTBY_NULLS_MIDDLE', '']) {
      expectRejected(index, 'nulls_ordering', 'SORTBY_NULLS_FIRST', value, pretty);
    }
    for (const value of ['JOIN_SEMI', 'JOIN_ANTI', 'JOIN_SIDEWAYS', 'LEFT', '']) {
      expectRejected(join, 'jointype', 'JOIN_LEFT', value, pretty);
    }
  });
});
