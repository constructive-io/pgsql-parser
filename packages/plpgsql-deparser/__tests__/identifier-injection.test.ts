import { loadModule, parsePlPgSQLSync } from 'libpg-query';

import { deparseSync, PLpgSQLParseResult } from '../src';
import { testUtils } from '../test-utils';

describe('PL/pgSQL identifier quoting and statement injection prevention', () => {
  beforeAll(async () => {
    await loadModule();
  });

  const id = 'a; DROP TABLE t';

  const cases: [string, string][] = [
    [
      'block label and EXIT',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ <<"${id}">> BEGIN EXIT "${id}"; END "${id}"; $$`,
    ],
    [
      'variable declaration and assignment',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ DECLARE "${id}" int := 1; BEGIN "${id}" := 2; END; $$`,
    ],
    [
      'record variable and SELECT INTO',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ DECLARE "${id}" record; BEGIN SELECT 1 INTO "${id}"; END; $$`,
    ],
    [
      'FOR integer loop label and variable',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN <<"${id}">> FOR "${id}" IN 1..5 LOOP CONTINUE "${id}"; END LOOP "${id}"; END; $$`,
    ],
    [
      'WHILE loop label',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN <<"${id}">> WHILE false LOOP EXIT "${id}"; END LOOP "${id}"; END; $$`,
    ],
    [
      'LOOP label',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN <<"${id}">> LOOP EXIT "${id}"; END LOOP "${id}"; END; $$`,
    ],
    [
      'FOR query loop label and target',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  "${id}" record;\nBEGIN\n  <<"${id}">>\n  FOR "${id}" IN SELECT 1 LOOP\n    EXIT "${id}";\n  END LOOP "${id}";\nEND; $$`,
    ],
    [
      'FOR EXECUTE loop label and target',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  "${id}" record;\nBEGIN\n  <<"${id}">>\n  FOR "${id}" IN EXECUTE 'SELECT 1' LOOP\n    EXIT "${id}";\n  END LOOP "${id}";\nEND; $$`,
    ],
    [
      'FOREACH loop label and target',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  "${id}" int;\nBEGIN\n  <<"${id}">>\n  FOREACH "${id}" IN ARRAY ARRAY[1,2] LOOP\n    EXIT "${id}";\n  END LOOP "${id}";\nEND; $$`,
    ],
    [
      'cursor variable, parameter, OPEN, FETCH, CLOSE',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  "${id}" CURSOR ("${id}" int) FOR SELECT 1;\n  r record;\nBEGIN\n  OPEN "${id}"(1);\n  FETCH "${id}" INTO r;\n  CLOSE "${id}";\nEND; $$`,
    ],
    [
      'FOR cursor loop label and cursor name',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  "${id}" CURSOR FOR SELECT 1;\n  r record;\nBEGIN\n  <<"${id}">>\n  FOR r IN "${id}" LOOP\n    EXIT "${id}";\n  END LOOP "${id}";\nEND; $$`,
    ],
    [
      'GET DIAGNOSTICS target',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ DECLARE "${id}" int; BEGIN GET DIAGNOSTICS "${id}" = ROW_COUNT; END; $$`,
    ],
    [
      'EXECUTE INTO target',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ DECLARE "${id}" int; BEGIN EXECUTE 'SELECT 1' INTO "${id}"; END; $$`,
    ],
    [
      'RETURN NEXT variable',
      `CREATE FUNCTION f() RETURNS SETOF int LANGUAGE plpgsql AS $$ DECLARE "${id}" int := 1; BEGIN RETURN NEXT "${id}"; END; $$`,
    ],
    [
      'ALIAS declaration targeting positional parameter',
      `CREATE FUNCTION f(int) RETURNS void LANGUAGE plpgsql AS $$ DECLARE "${id}" ALIAS FOR $1; BEGIN NULL; END; $$`,
    ],
    [
      'block-qualified INTO target with special characters',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ <<"my; lbl">> DECLARE "a; x" int; b int; BEGIN SELECT 1, 2 INTO "my; lbl"."a; x", b; END; $$`,
    ],
    [
      'unqualified INTO target containing a dot',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ DECLARE "a.b" int; c int; BEGIN SELECT 1, 2 INTO "a.b", c; END; $$`,
    ],
    [
      'block-qualified INTO alias',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ <<"outer; lbl">> DECLARE x int; "a; alias" ALIAS FOR x; y int; BEGIN SELECT 1, 2 INTO "outer; lbl"."a; alias", y; END; $$`,
    ],
    [
      'quoted table and column in %ROWTYPE and %TYPE declarations',
      `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  r "${id}"%ROWTYPE;\n  v "${id}"."${id}"%TYPE;\nBEGIN\n  NULL;\nEND; $$`,
    ],
  ];

  it.each(cases)('round-trips %s without statement injection', async (name, sql) => {
    const parsed = parsePlPgSQLSync(sql) as unknown as PLpgSQLParseResult;
    const body = deparseSync(parsed);
    expect(body).toContain('"');
    await testUtils.expectAstMatch(name, sql);
  });

  it('preserves unquoted uppercase %TYPE and %ROWTYPE references without forcing quotes', async () => {
    const sql = `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  r MyTable%ROWTYPE;\n  v MyTable.MyCol%TYPE;\nBEGIN\n  NULL;\nEND; $$`;
    const parsed = parsePlPgSQLSync(sql) as unknown as PLpgSQLParseResult;
    const body = deparseSync(parsed);
    expect(body).not.toContain('"');
    expect(body).toContain('MyTable%ROWTYPE');
    expect(body).toContain('MyTable.MyCol%TYPE');
    await testUtils.expectAstMatch('unquoted uppercase %TYPE/%ROWTYPE', sql);
  });

  it('ignores whitespace around dots in quoted qualified type references', async () => {
    const sql = `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  v "MySchema" . "MyCol"%TYPE;\nBEGIN\n  NULL;\nEND; $$`;
    const parsed = parsePlPgSQLSync(sql) as unknown as PLpgSQLParseResult;
    const body = deparseSync(parsed);
    expect(body).toContain('"MySchema"."MyCol"%TYPE');
  });

  it('keeps block and record qualifiers separate in block-qualified INTO record field targets', async () => {
    const plainSql = `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\n<<lbl>>\nDECLARE\n  r record;\n  x int;\nBEGIN\n  SELECT 1, 2 INTO lbl.r.col, x;\nEND; $$`;
    const plainParsed = parsePlPgSQLSync(plainSql) as unknown as PLpgSQLParseResult;
    const plainBody = deparseSync(plainParsed);
    expect(plainBody).toContain('INTO lbl.r.col, x');
    expect(plainBody).not.toContain('"lbl.r"');
    await testUtils.expectAstMatch('plain block-qualified record field INTO', plainSql);

    const dottedSql = `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\n<<"lbl.1">>\nDECLARE\n  "r.1" record;\n  x int;\nBEGIN\n  SELECT 1, 2 INTO "lbl.1"."r.1"."col.1", x;\nEND; $$`;
    const dottedParsed = parsePlPgSQLSync(dottedSql) as unknown as PLpgSQLParseResult;
    const dottedBody = deparseSync(dottedParsed);
    expect(dottedBody).toContain('INTO "lbl.1"."r.1"."col.1", x');
    await testUtils.expectAstMatch('quoted dotted block-qualified record field INTO', dottedSql);

    const aliasSql = `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nDECLARE\n  r record;\n  "a.b" ALIAS FOR r;\n  x int;\nBEGIN\n  SELECT 1, 2 INTO "a.b".col, x;\nEND; $$`;
    const aliasParsed = parsePlPgSQLSync(aliasSql) as unknown as PLpgSQLParseResult;
    const aliasBody = deparseSync(aliasParsed);
    expect(aliasBody).toContain('INTO "a.b".col, x');
    await testUtils.expectAstMatch('quoted dotted record alias INTO', aliasSql);
  });
});
