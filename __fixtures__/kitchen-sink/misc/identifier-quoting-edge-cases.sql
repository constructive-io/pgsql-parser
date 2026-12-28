SELECT NULL::pg_catalog."A", NULL::pg_catalog.int4, NULL::pg_catalog."char";
CREATE TABLE t (a pg_catalog."a""b", b pg_catalog."x) y");

CREATE TABLE t (a text STORAGE "a, b", b text STORAGE DEFAULT, c text STORAGE EXTERNAL);
CREATE TABLE t (b int, c int, EXCLUDE USING gist (b WITH OPERATOR("x) y".=), c WITH &&));
CREATE TABLE t (b int, c int, EXCLUDE USING gist (b WITH =, c WITH &&));

GRANT "a, b", "A", SELECT, INSERT, REFERENCES (a), CREATE, TEMP ON a TO b;
GRANT ALTER SYSTEM ON PARAMETER p TO b;
GRANT ALL ON a TO b;
GRANT r TO b WITH "a, b" TRUE;
REVOKE "A" OPTION FOR r FROM b;
GRANT r TO b WITH INHERIT FALSE, SET TRUE;
REVOKE ADMIN OPTION FOR r FROM b;

ALTER FUNCTION f() PARALLEL "a, b" SUPPORT "A"."a""b";
ALTER FUNCTION f() PARALLEL SAFE SUPPORT s.g;
DROP TRANSFORM FOR int LANGUAGE "a, b";
DROP TRANSFORM FOR int LANGUAGE plpgsql;

CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, "x) y", "A");
CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, commutator = ===, negator = !==, hashes, MERGES);
CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, commutator = OPERATOR("A".===));
CREATE OPERATOR === (FUNCTION = f, LEFTARG = int, RIGHTARG = int, commutator = "a, b", negator = "a""b");
CREATE TYPE t (commutator = "a, b", negator = "x) y");
CREATE TYPE t (commutator = ===, negator = !==);

GRANT SET ON PARAMETER my_ext.my_param TO r;
GRANT SET ON PARAMETER extension_parameter_namespace_long.long_parameter_identifier_example TO r;
REVOKE SET ON PARAMETER "a..b", "A"."x) y", my_ext."select" FROM r;
