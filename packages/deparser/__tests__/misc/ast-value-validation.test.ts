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
