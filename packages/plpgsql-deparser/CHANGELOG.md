# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [18.3.20](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.19...plpgsql-deparser%4018.3.20) (2026-12-29)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.19](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.18...plpgsql-deparser%4018.3.19) (2026-12-29)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.18](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.17...plpgsql-deparser%4018.3.18) (2026-12-28)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.17](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.16...plpgsql-deparser%4018.3.17) (2026-12-15)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.16](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.15...plpgsql-deparser%4018.3.16) (2026-12-11)

### Bug Fixes

- **security:** quote identifiers across SQL, PL/pgSQL, and transform deparsers ([#413](https://github.com/constructive-io/pgsql-parser/issues/413)) ([f5fe525](https://github.com/constructive-io/pgsql-parser/commit/f5fe525928ce0f2393a3264d3bad8750eabaf73c))

## [18.3.15](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.14...plpgsql-deparser%4018.3.15) (2026-11-28)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.14](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.13...plpgsql-deparser%4018.3.14) (2026-11-26)

### Bug Fixes

- **deps:** bump libpg-query to 18.3.0 ([#410](https://github.com/constructive-io/pgsql-parser/issues/410)) ([4ed0945](https://github.com/constructive-io/pgsql-parser/commit/4ed09453f2081009fc73b271ad50f3edcf09c756))

## [18.3.13](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.12...plpgsql-deparser%4018.3.13) (2026-11-26)

### Bug Fixes

- **deps:** bump libpg-query to 18.2.7 ([#408](https://github.com/constructive-io/pgsql-parser/issues/408)) ([432410e](https://github.com/constructive-io/pgsql-parser/commit/432410e0803038391bd1e3b9b20086e7d6b491d2))

## [18.3.12](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.11...plpgsql-deparser%4018.3.12) (2026-11-25)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.11](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.10...plpgsql-deparser%4018.3.11) (2026-11-24)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.10](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.9...plpgsql-deparser%4018.3.10) (2026-11-23)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.9](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.8...plpgsql-deparser%4018.3.9) (2026-11-22)

### Bug Fixes

- **plpgsql-deparser:** keep CONSTANT, NOT NULL and defaults on record declarations ([725b65a](https://github.com/constructive-io/pgsql-parser/commit/725b65a268db00dc7d81ae89842b4a841509e5dd))

## [18.3.8](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.7...plpgsql-deparser%4018.3.8) (2026-11-21)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.7](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.6...plpgsql-deparser%4018.3.7) (2026-11-21)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.6](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.5...plpgsql-deparser%4018.3.6) (2026-11-21)

### Bug Fixes

- **plpgsql-deparser:** preserve internal char declaration quotes ([543cbd4](https://github.com/constructive-io/pgsql-parser/commit/543cbd49df7a598b600df78f12b76ff153f9578c))
- **plpgsql-deparser:** preserve required simple type quoting ([0f3ca11](https://github.com/constructive-io/pgsql-parser/commit/0f3ca118f3a159ae768d2129f844612fab1ec7bb))

## [18.3.5](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.4...plpgsql-deparser%4018.3.5) (2026-11-13)

### Bug Fixes

- **deparser:** preserve multi-line string literals in pretty mode and parenthesize indirection targets ([2b646ac](https://github.com/constructive-io/pgsql-parser/commit/2b646ac710450789fd4828ecd1173522dd84e1ab))
- **plpgsql-deparser:** keep IN (...) conditions of a searched CASE ([68b056a](https://github.com/constructive-io/pgsql-parser/commit/68b056a251fd0d58fd21c0c13dc63de8a46be229))

## [18.3.4](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.3...plpgsql-deparser%4018.3.4) (2026-11-12)

### Bug Fixes

- **deps:** libpg-query 18.2.4, @pgsql/parser ^1.6.4 (Cloudflare Workers loadModule fix) ([e197bb7](https://github.com/constructive-io/pgsql-parser/commit/e197bb715fe02a1684f6d79aaff02393acda096e))

## [18.3.3](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.2...plpgsql-deparser%4018.3.3) (2026-11-05)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.2](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.1...plpgsql-deparser%4018.3.2) (2026-10-31)

**Note:** Version bump only for package plpgsql-deparser

## [18.3.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.3.0...plpgsql-deparser%4018.3.1) (2026-10-25)

### Bug Fixes

- **deps:** bump libpg-query to 18.2.1 and @pgsql/parser to ^1.6.1 ([5c0cc33](https://github.com/constructive-io/pgsql-parser/commit/5c0cc33f972d22a411469b6dac82c208b4daeda1))

# [18.3.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.14...plpgsql-deparser%4018.3.0) (2026-10-24)

### Bug Fixes

- **deps:** bump libpg-query to 18.2.0 and the 13-17 lines to their new releases ([46ae9bd](https://github.com/constructive-io/pgsql-parser/commit/46ae9bd8be4bacb6e72b9a2606ab39a7a69f3219))

## [18.2.14](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.13...plpgsql-deparser%4018.2.14) (2026-10-13)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.13](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.12...plpgsql-deparser%4018.2.13) (2026-10-12)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.12](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.11...plpgsql-deparser%4018.2.12) (2026-10-07)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.11](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.10...plpgsql-deparser%4018.2.11) (2026-10-05)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.10](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.9...plpgsql-deparser%4018.2.10) (2026-09-17)

### Bug Fixes

- **deparser:** PG18 regress round-trip sweep fixes ([20649be](https://github.com/constructive-io/pgsql-parser/commit/20649befbf24e2d2997fd58ff13f07fb08afbd3a))

## [18.2.9](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.8...plpgsql-deparser%4018.2.9) (2026-09-17)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.8](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.7...plpgsql-deparser%4018.2.8) (2026-08-19)

### Bug Fixes

- **plpgsql-deparser:** move libpg-query to dependencies ([8838958](https://github.com/constructive-io/pgsql-parser/commit/8838958675eeb807320ec499ec5ab7e17715780c))

## [18.2.7](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.6...plpgsql-deparser%4018.2.7) (2026-08-07)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.6](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.5...plpgsql-deparser%4018.2.6) (2026-08-07)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.5](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser%4018.2.4...plpgsql-deparser%4018.2.5) (2026-08-07)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.4](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.2.3...plpgsql-deparser@18.2.4) (2026-08-07)

### Bug Fixes

- **plpgsql-deparser:** decide assignment targets by parse mode, not a ':=' substring test ([2f7a111](https://github.com/constructive-io/pgsql-parser/commit/2f7a111b21a8359a4a7ef2d47b639eec8056acd8))

## [18.2.3](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.2.2...plpgsql-deparser@18.2.3) (2026-08-03)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.2](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.2.1...plpgsql-deparser@18.2.2) (2026-08-02)

**Note:** Version bump only for package plpgsql-deparser

## [18.2.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.2.0...plpgsql-deparser@18.2.1) (2026-08-01)

**Note:** Version bump only for package plpgsql-deparser

# [18.2.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.1.3...plpgsql-deparser@18.2.0) (2026-08-01)

**Note:** Version bump only for package plpgsql-deparser

## [18.1.3](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.1.2...plpgsql-deparser@18.1.3) (2026-07-31)

**Note:** Version bump only for package plpgsql-deparser

## [18.1.2](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.1.1...plpgsql-deparser@18.1.2) (2026-07-22)

### Bug Fixes

- **plpgsql-deparser:** emit ALIAS FOR declarations from parser alias metadata ([b6ffee2](https://github.com/constructive-io/pgsql-parser/commit/b6ffee2a72c5eae56fbf02493ee04521fd71d9af))

## [18.1.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@18.1.0...plpgsql-deparser@18.1.1) (2026-07-21)

### Bug Fixes

- resolve OUT-param varno by signature names for bare RETURN ([2170367](https://github.com/constructive-io/pgsql-parser/commit/217036751ec760a1a76cb1a3b15eb8608fad2485))

# [18.1.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@1.0.0...plpgsql-deparser@18.1.0) (2026-07-21)

**Note:** Version bump only for package plpgsql-deparser

# [1.0.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.8.0...plpgsql-deparser@1.0.0) (2026-07-21)

### Bug Fixes

- quote typname parts when hydration parse fails (PG18 unquoted typnames) ([033dfd6](https://github.com/constructive-io/pgsql-parser/commit/033dfd6d9c082ca62e879acd399136e8625f47a5))
- retry typname hydration with quoted parts when unquoted parse yields no TypeName ([bdf6e90](https://github.com/constructive-io/pgsql-parser/commit/bdf6e902c3a9d5cecb48ce8a9ef4c39aede9d99f))

### Features

- PostgreSQL 18 support (libpg-query 18.1.1, @pgsql/types 18) ([a8d5cfe](https://github.com/constructive-io/pgsql-parser/commit/a8d5cfef9422a873a90a5736551bae291bbdff47))

# [0.8.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.13...plpgsql-deparser@0.8.0) (2026-07-21)

### Bug Fixes

- **plpgsql-deparser:** keep RETURN NEXT bare when retvarno targets the function's OUT parameters ([68896e1](https://github.com/constructive-io/pgsql-parser/commit/68896e1ae9353e43c7c443be5c90582bd0291f3b))
- **plpgsql-deparser:** unwrap the compiler-generated wrapper block around top-level EXCEPTION blocks ([ac04253](https://github.com/constructive-io/pgsql-parser/commit/ac04253799d2578869f626dfeec6df601f9326a1))

## [0.7.13](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.12...plpgsql-deparser@0.7.13) (2026-07-21)

### Bug Fixes

- **plpgsql-deparser:** bound cursor argument lists and RAISE SQLSTATE conditions ([51d4b77](https://github.com/constructive-io/pgsql-parser/commit/51d4b7778a4154b7619f2c98309b5e89aea73fae))

## [0.7.12](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.11...plpgsql-deparser@0.7.12) (2026-07-20)

### Bug Fixes

- **plpgsql-deparser:** case-insensitive %rowtype/%type detection in deparseType ([d858de3](https://github.com/constructive-io/pgsql-parser/commit/d858de3b3c59929d8040d000416e1704c621bd0c))
- **plpgsql-deparser:** dehydrate hydrated type-names via AST (handle CAST deparse form), preserving array bounds ([e689ce1](https://github.com/constructive-io/pgsql-parser/commit/e689ce1e7f28d5fa3275ccbad1eba4b13ecf3488))

## [0.7.11](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.10...plpgsql-deparser@0.7.11) (2026-07-20)

**Note:** Version bump only for package plpgsql-deparser

## [0.7.10](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.9...plpgsql-deparser@0.7.10) (2026-07-20)

### Bug Fixes

- **plpgsql-deparser:** cursor SCROLL options, FETCH/MOVE directions, SQLSTATE conditions, bare RAISE, subscripted assignment targets ([4f7de71](https://github.com/constructive-io/pgsql-parser/commit/4f7de7107bb31eea04a22444e15c6a5ae4223da0))

## [0.7.9](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.8...plpgsql-deparser@0.7.9) (2026-07-19)

### Bug Fixes

- **plpgsql-deparser:** re-insert INTO after DML RETURNING and skip implicit final RETURN ([8b162ff](https://github.com/constructive-io/pgsql-parser/commit/8b162ff2e2422dcc9ef988e3521f6a5516713273))

## [0.7.8](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.7...plpgsql-deparser@0.7.8) (2026-07-11)

**Note:** Version bump only for package plpgsql-deparser

## [0.7.7](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.6...plpgsql-deparser@0.7.7) (2026-04-07)

### Bug Fixes

- resolve 7 plpgsql_schema_rename fixture failures ([9656922](https://github.com/constructive-io/pgsql-parser/commit/9656922e20c7c84c2656788eaa83fd9e04844ea4))

## [0.7.6](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.5...plpgsql-deparser@0.7.6) (2026-03-15)

**Note:** Version bump only for package plpgsql-deparser

## [0.7.5](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.4...plpgsql-deparser@0.7.5) (2026-03-15)

### Bug Fixes

- update plpgsql-deparser snapshots for VALUES formatting fix ([a436937](https://github.com/constructive-io/pgsql-parser/commit/a436937c17253e9a3ecc39d07e0d49f14f7fe363))

## [0.7.4](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.3...plpgsql-deparser@0.7.4) (2026-03-04)

**Note:** Version bump only for package plpgsql-deparser

## [0.7.3](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.2...plpgsql-deparser@0.7.3) (2026-01-23)

### Bug Fixes

- normalize whitespace after INTO clause insertion ([6cfb699](https://github.com/constructive-io/pgsql-parser/commit/6cfb699fc7df8d4479233ff86c300b3ad1b5c547))
- update pretty test snapshots for whitespace normalization ([f9012e0](https://github.com/constructive-io/pgsql-parser/commit/f9012e03f517e9bfbf017f62f6ffc471709ca9cb))

## [0.7.2](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.1...plpgsql-deparser@0.7.2) (2026-01-13)

**Note:** Version bump only for package plpgsql-deparser

## [0.7.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.7.0...plpgsql-deparser@0.7.1) (2026-01-08)

### Bug Fixes

- **plpgsql-deparser:** use QuoteUtils for schema-qualified type names ([cd117b6](https://github.com/constructive-io/pgsql-parser/commit/cd117b6d1df18de732873dcbf9ce7ec13efa71cf))

# [0.7.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.6.2...plpgsql-deparser@0.7.0) (2026-01-08)

### Features

- **plpgsql-deparser:** add PLpgSQL_type hydration support ([42ac2e2](https://github.com/constructive-io/pgsql-parser/commit/42ac2e28fe3284049045a7596928e791b7491b2e))

## [0.6.2](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.6.1...plpgsql-deparser@0.6.2) (2026-01-07)

### Bug Fixes

- **plpgsql-deparser:** filter out implicit sqlstate/sqlerrm variables ([aec8d3d](https://github.com/constructive-io/pgsql-parser/commit/aec8d3dc608e6b22d7f6337469fb106c41160265))
- **plpgsql-deparser:** fix 2 more failing fixtures (189/190 now pass) ([707e36e](https://github.com/constructive-io/pgsql-parser/commit/707e36e7d8214ca9748f7b8fc621b334c40736ab))
- **plpgsql-deparser:** fix EXCEPTION block handling in deparser ([64c900c](https://github.com/constructive-io/pgsql-parser/commit/64c900c001818867026225f81b7068bc1d939a6e))
- **plpgsql-deparser:** preserve schema qualification in %rowtype/%type references ([13cff51](https://github.com/constructive-io/pgsql-parser/commit/13cff5116616464ded51df21c28d2d61383aefbe))
- **plpgsql-deparser:** support nested DECLARE blocks inside FOR loops ([4029221](https://github.com/constructive-io/pgsql-parser/commit/402922177ff159b8cdf8652fcdfdd9dc9066f571))
- **test-utils:** filter out varno values during AST comparison ([9d79484](https://github.com/constructive-io/pgsql-parser/commit/9d79484b92b4482d17dc51ace93f99f906602d57))

## [0.6.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.6.0...plpgsql-deparser@0.6.1) (2026-01-06)

**Note:** Version bump only for package plpgsql-deparser

# [0.6.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.5.4...plpgsql-deparser@0.6.0) (2026-01-06)

### Features

- **plpgsql-deparser:** add context-based RETURN statement handling ([d8360b6](https://github.com/constructive-io/pgsql-parser/commit/d8360b62db4176aa21bad22d63c15fe58435345f))

## [0.5.4](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.5.3...plpgsql-deparser@0.5.4) (2026-01-06)

### Bug Fixes

- **plpgsql-deparser:** fix PERFORM, INTO, and recfield bugs ([f791150](https://github.com/constructive-io/pgsql-parser/commit/f791150696d703e591afc3411886d598d51ecff1))
- **plpgsql-deparser:** normalize whitespace after INTO insertion ([2769aa6](https://github.com/constructive-io/pgsql-parser/commit/2769aa67f12047abd9dee38ef0a350f2613f15c5))

## [0.5.3](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.5.2...plpgsql-deparser@0.5.3) (2026-01-06)

### Bug Fixes

- **plpgsql-deparser:** expand PLpgSQL_row fields when refname is '(unnamed row)' ([eec5a55](https://github.com/constructive-io/pgsql-parser/commit/eec5a55d24282868836daade8ab38e631acb7bb0))

## [0.5.2](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.5.1...plpgsql-deparser@0.5.2) (2026-01-06)

### Bug Fixes

- **plpgsql-deparser:** handle = assignment operator in splitAssignment ([cbbc4ac](https://github.com/constructive-io/pgsql-parser/commit/cbbc4ac4f77493bf5ac539828f35229d915d9bb4))

## [0.5.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.5.0...plpgsql-deparser@0.5.1) (2026-01-06)

### Bug Fixes

- **plpgsql-deparser:** handle already hydrated expressions in hydrateExpression ([2b24932](https://github.com/constructive-io/pgsql-parser/commit/2b249324c6311e3211d1a627d1d872ed70e1ab90))

# [0.5.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.4.2...plpgsql-deparser@0.5.0) (2026-01-05)

### Features

- **plpgsql-deparser:** enable heterogeneous deparse for AST-based transformations ([e6383c9](https://github.com/constructive-io/pgsql-parser/commit/e6383c90db389fdb80e456cb54b30121e7ef436d))

## [0.4.2](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.4.1...plpgsql-deparser@0.4.2) (2026-01-05)

**Note:** Version bump only for package plpgsql-deparser

## [0.4.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.4.0...plpgsql-deparser@0.4.1) (2026-01-03)

### Bug Fixes

- **plpgsql-deparser:** indent all lines of multi-line statements ([36dd819](https://github.com/constructive-io/pgsql-parser/commit/36dd819c39fb193fbc90797bba7d144beae0bdbe))

# [0.4.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.3.0...plpgsql-deparser@0.4.0) (2026-01-01)

### Features

- **plpgsql-deparser:** add DehydrationOptions to thread SQL deparse options ([1278b39](https://github.com/constructive-io/pgsql-parser/commit/1278b391534f4627997b09db909b143984d4c24b))
- **plpgsql-deparser:** deparse modified AST for sql-stmt kind ([070f9a0](https://github.com/constructive-io/pgsql-parser/commit/070f9a0013cbc3f260f99c375070ad01fcf161b8))

# [0.3.0](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.2.1...plpgsql-deparser@0.3.0) (2025-12-31)

### Features

- **deparser:** add pretty printing for CREATE FUNCTION params and RETURNS TABLE ([9dda8d1](https://github.com/constructive-io/pgsql-parser/commit/9dda8d1bf8c9d18a82ad3e462d93edb93e8662eb))
- **plpgsql-deparser:** add dehydratePlpgsqlAst and demo test ([b530f17](https://github.com/constructive-io/pgsql-parser/commit/b530f17c0f80b0a82bcc1ea6d86a83661293c56e))
- **plpgsql-deparser:** add hydratePlpgsqlAst for parsing embedded SQL expressions ([c8e23a1](https://github.com/constructive-io/pgsql-parser/commit/c8e23a110640d55f74c0e5b1d0145eab831cafff))
- **plpgsql-deparser:** include full CREATE FUNCTION in hydrate demo ([c1698f9](https://github.com/constructive-io/pgsql-parser/commit/c1698f9b39569e4f3890361c89123bb9400b34e1))

## [0.2.1](https://github.com/constructive-io/pgsql-parser/compare/plpgsql-deparser@0.2.0...plpgsql-deparser@0.2.1) (2025-12-31)

**Note:** Version bump only for package plpgsql-deparser

# 0.2.0 (2025-12-31)

### Bug Fixes

- improve loop variable handling and add plpgsql-pretty snapshot tests ([89a0621](https://github.com/constructive-io/pgsql-parser/commit/89a0621a00ed17c1415e508ff3b2418f18abd5d1))

### Features

- add fixture generation and round-trip testing for plpgsql-deparser ([7354e55](https://github.com/constructive-io/pgsql-parser/commit/7354e55d8387e6e4132c9ff8fdc4881bb042b4f1))
- add fixture pipeline using @libpg-query/parser for plpgsql-deparser ([7c4d752](https://github.com/constructive-io/pgsql-parser/commit/7c4d7525ca1ecfeef3ff22f8f393b35f9afd6472))
- scaffold plpgsql-deparser package for PL/pgSQL AST deparsing ([426f297](https://github.com/constructive-io/pgsql-parser/commit/426f297d9d17e0b2abadf5182d2723f05c3fbdfa))
