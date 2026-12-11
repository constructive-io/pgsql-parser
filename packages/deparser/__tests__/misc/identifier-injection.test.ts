import { loadModule, parseSync } from 'libpg-query';

import { deparseSync } from '../../src';
import { expectParseDeparse } from '../../test-utils';

describe('identifier quoting and statement injection prevention', () => {
  beforeAll(async () => {
    await loadModule();
  });

  describe('control cases remain unquoted', () => {
    it.each([
      ['LISTEN chan', 'LISTEN chan'],
      ['UNLISTEN chan', 'UNLISTEN chan'],
      ["NOTIFY chan, 'hi'", "NOTIFY chan , 'hi'"],
      ['PREPARE p AS SELECT 1', 'PREPARE p AS SELECT 1'],
      ['EXECUTE p', 'EXECUTE p'],
      ['DEALLOCATE p', 'DEALLOCATE p'],
    ])('%s deparses cleanly as a single statement', (sql, expected) => {
      const ast = parseSync(sql);
      const out = deparseSync(ast);
      expect(out).toBe(expected);
      expect(parseSync(out).stmts).toHaveLength(1);
    });
  });

  describe('reported PoC payloads cannot inject extra statements', () => {
    it.each([
      'LISTEN "a; DROP TABLE t"',
      'UNLISTEN "a; DROP TABLE t"',
      'NOTIFY "a; DROP TABLE t"',
      'NOTIFY "a; DROP TABLE t", \'hi\'',
      'PREPARE "p AS SELECT 1; DROP TABLE t; --" AS SELECT 1',
      'EXECUTE "a; DROP TABLE t"',
      'DEALLOCATE "a; DROP TABLE t"',
      'WITH "x AS (SELECT 1) DELETE FROM users --" AS (SELECT 1) SELECT * FROM "x AS (SELECT 1) DELETE FROM users --"',
      'WITH "ok name" AS (SELECT 1) SELECT * FROM "ok name"',
    ])('round-trips %s as a single statement', async (sql) => {
      const ast = parseSync(sql);
      expect(ast.stmts).toHaveLength(1);
      for (const pretty of [false, true]) {
        const out = deparseSync(ast, { pretty });
        const reparsed = parseSync(out);
        expect(reparsed.stmts).toHaveLength(1);
      }
      await expectParseDeparse(sql);
    });
  });

  describe('full audit: all other identifier positions round-trip safely', () => {
    const id = 'a; DROP TABLE t';
    const cases = [
      // WindowDef name and refname
      `SELECT sum(x) OVER "${id}" FROM t`,
      `SELECT sum(x) OVER ("${id}") FROM t`,
      `SELECT sum(x) OVER w FROM t WINDOW "${id}" AS ()`,
      // NamedArgExpr
      `SELECT f("${id}" => 1)`,
      // CallStmt
      `CALL "${id}"("${id}" => 1)`,
      // InsertStmt ON CONFLICT ON CONSTRAINT & multi-assign DO UPDATE
      `INSERT INTO t (a) VALUES (1) ON CONFLICT ON CONSTRAINT "${id}" DO NOTHING`,
      `INSERT INTO t ("${id}", b) VALUES (1, 2) ON CONFLICT (b) DO UPDATE SET ("${id}", b) = (1, 2)`,
      // CreateFdwStmt + HANDLER/VALIDATOR + OPTIONS
      `CREATE FOREIGN DATA WRAPPER "${id}"`,
      `CREATE FOREIGN DATA WRAPPER "${id}" HANDLER "${id}" VALIDATOR "${id}" OPTIONS ("${id}" 'v')`,
      // AlterFdwStmt / AlterForeignServerStmt / AlterUserMappingStmt OPTIONS ADD/SET/DROP
      `ALTER FOREIGN DATA WRAPPER "${id}" OPTIONS (ADD "${id}" 'v', SET "${id}" 'v', DROP "${id}")`,
      `ALTER SERVER "${id}" OPTIONS (ADD "${id}" 'v', SET "${id}" 'v', DROP "${id}")`,
      `ALTER USER MAPPING FOR "${id}" SERVER "${id}" OPTIONS (ADD "${id}" 'v', DROP "${id}")`,
      // CreateEventTrigStmt eventname and WHEN clause
      `CREATE EVENT TRIGGER tr ON "${id}" EXECUTE FUNCTION f()`,
      `CREATE EVENT TRIGGER tr ON ddl_command_start WHEN "${id}" IN ('x') EXECUTE FUNCTION f()`,
      // Operator class & family amname and CreateOpClassItem FUNCTION name
      `CREATE OPERATOR CLASS "${id}" FOR TYPE int USING "${id}" AS FUNCTION 1 "${id}"(int, int)`,
      `CREATE OPERATOR FAMILY "${id}" USING "${id}"`,
      `ALTER OPERATOR FAMILY "${id}" USING "${id}" ADD OPERATOR 1 +(int, int)`,
      // AlterRoleSetStmt SET / RESET
      `ALTER ROLE r SET "${id}" TO 1`,
      `ALTER ROLE r RESET "${id}"`,
      // CreateFunctionStmt LANGUAGE
      `CREATE FUNCTION f() RETURNS void LANGUAGE "${id}" AS $$ $$`,
      // ExplainStmt options
      `EXPLAIN ("${id}" true) SELECT 1`,
      `EXPLAIN (FORMAT "${id}") SELECT 1`,
      // AlterTableStmt reloptions & ALTER COLUMN RESET
      `ALTER TABLE t SET ("${id}" = 1)`,
      `ALTER TABLE t SET ("${id}"."${id}" = 1)`,
      `ALTER TABLE t ALTER COLUMN a RESET ("${id}")`,
      // ViewStmt WITH options
      `CREATE VIEW v WITH ("${id}" = 1) AS SELECT 1`,
      // CopyStmt WITH options
      `COPY t FROM STDIN WITH ("${id}")`,
      // DefineStmt (CREATE TYPE) and AlterOperatorStmt
      `CREATE TYPE tp (INPUT = "${id}")`,
      `ALTER OPERATOR +(int, int) SET ("${id}" = f)`,
      `ALTER OPERATOR +(int, int) SET (RESTRICT = "${id}")`,
      // Generic DefElem options (VACUUM, PUBLICATION, SUBSCRIPTION, COLLATION)
      `VACUUM ("${id}") t`,
      `CREATE PUBLICATION p FOR ALL TABLES WITH ("${id}" = true)`,
      `CREATE SUBSCRIPTION s CONNECTION 'x' PUBLICATION p WITH ("${id}" = true)`,
      `CREATE COLLATION c ("${id}" = 'en_US')`,
      // Embedded double-quotes in identifiers
      'LISTEN "has ""quotes"""',
      'PREPARE "has ""quotes""" AS SELECT 1',
      'WITH "has ""quotes""" AS (SELECT 1) SELECT * FROM "has ""quotes"""',
    ];

    it.each(cases)('round-trips %s without statement injection', async (sql) => {
      const ast = parseSync(sql);
      expect(ast.stmts).toHaveLength(1);
      for (const pretty of [false, true]) {
        const out = deparseSync(ast, { pretty });
        const reparsed = parseSync(out);
        expect(reparsed.stmts).toHaveLength(1);
      }
      await expectParseDeparse(sql);
    });
  });
});
