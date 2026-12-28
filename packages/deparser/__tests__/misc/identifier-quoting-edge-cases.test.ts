import { expectParseDeparse } from '../../test-utils';

describe('identifier quoting in SQL statements', () => {
  it.each([
    ['catalog type in a cast', 'SELECT NULL::pg_catalog."A"'],
    ['catalog types in column definitions', 'CREATE TABLE t (a pg_catalog."a""b", b pg_catalog."x) y")'],
    ['built-in catalog types', 'SELECT NULL::pg_catalog.int4, NULL::pg_catalog."char"'],
    ['named storage', 'CREATE TABLE t (a text STORAGE "a, b")'],
    ['storage keywords', 'CREATE TABLE t (a text STORAGE DEFAULT, b text STORAGE EXTERNAL)'],
    ['qualified exclusion operator', 'CREATE TABLE t (b int, EXCLUDE USING gist (b WITH OPERATOR("x) y".=)))'],
    ['unqualified exclusion operators', 'CREATE TABLE t (b int, c int, EXCLUDE USING gist (b WITH =, c WITH &&))'],
    ['named privileges', 'GRANT "a, b", "A" ON a TO b'],
    ['privilege keywords', 'GRANT SELECT, INSERT, REFERENCES (a), CREATE, TEMP ON a TO b'],
    ['alter system privilege', 'GRANT ALTER SYSTEM ON PARAMETER p TO b'],
    ['long dotted parameter name', 'GRANT SET ON PARAMETER extension_parameter_namespace_long.long_parameter_identifier_example TO r'],
    ['multiple quoted parameter names', 'REVOKE SET ON PARAMETER "a..b", "A"."x) y", my_ext."select" FROM r'],
    ['all privileges', 'GRANT ALL ON a TO b'],
    ['named grant option', 'GRANT r TO b WITH "a, b" TRUE'],
    ['named revoke option', 'REVOKE "A" OPTION FOR r FROM b'],
    ['grant option keywords', 'GRANT r TO b WITH INHERIT FALSE, SET TRUE'],
    ['revoke option keyword', 'REVOKE ADMIN OPTION FOR r FROM b'],
    ['named parallel option', 'ALTER FUNCTION f() PARALLEL "a, b"'],
    ['qualified support function', 'ALTER FUNCTION f() SUPPORT "A"."a""b"'],
    ['plain function options', 'ALTER FUNCTION f() PARALLEL SAFE SUPPORT s.g'],
    ['named transform language', 'DROP TRANSFORM FOR int LANGUAGE "a, b"'],
    ['plain transform language', 'DROP TRANSFORM FOR int LANGUAGE plpgsql'],
    ['named operator options', 'CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, "x) y", "A")'],
    ['operator names and flags', 'CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, commutator = ===, negator = !==, hashes, MERGES)'],
    ['qualified operator name', 'CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, commutator = OPERATOR("A".===))'],
    ['quoted operator option arguments', 'CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, commutator = "a, b", negator = "a""b")'],
    ['quoted type option arguments', 'CREATE TYPE t (commutator = "a, b", negator = "x) y")'],
    ['symbolic type option arguments', 'CREATE TYPE t (commutator = ===, negator = !==)'],
  ])('round-trips %s', async (_description, sql) => {
    await expectParseDeparse(sql);
  });

  it('emits dotted parameter names as separate identifiers', async () => {
    const sql = 'GRANT SET ON PARAMETER my_ext.my_param TO r';
    expect(await expectParseDeparse(sql)).toBe(sql);
  });
});
