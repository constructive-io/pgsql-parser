# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [18.2.9](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.8...%40pgsql%2Fquotes%4018.2.9) (2026-12-29)

### Bug Fixes

- **deparser:** throw on unknown enum-like AST values and non-operator names in operator class items ([#423](https://github.com/constructive-io/pgsql-parser/issues/423)) ([e624335](https://github.com/constructive-io/pgsql-parser/commit/e624335b939198b20397f834bab0ad0e518c2b52))

## [18.2.8](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.7...%40pgsql%2Fquotes%4018.2.8) (2026-12-28)

### Bug Fixes

- **deparser:** quote remaining unquoted identifier positions ([#417](https://github.com/constructive-io/pgsql-parser/issues/417)) ([d051272](https://github.com/constructive-io/pgsql-parser/commit/d0512721d9bb84d525b3a0b115d4e5b81c1a7057))

## [18.2.7](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.6...%40pgsql%2Fquotes%4018.2.7) (2026-12-11)

### Bug Fixes

- **security:** quote identifiers across SQL, PL/pgSQL, and transform deparsers ([#413](https://github.com/constructive-io/pgsql-parser/issues/413)) ([f5fe525](https://github.com/constructive-io/pgsql-parser/commit/f5fe525928ce0f2393a3264d3bad8750eabaf73c))

## [18.2.6](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.5...%40pgsql%2Fquotes%4018.2.6) (2026-11-24)

### Bug Fixes

- **deparser:** use QuoteUtils for typed identifiers ([bba99ad](https://github.com/constructive-io/pgsql-parser/commit/bba99ada7e920b7d8919de53f467552d166251a8))

## [18.2.5](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.4...%40pgsql%2Fquotes%4018.2.5) (2026-11-23)

**Note:** Version bump only for package @pgsql/quotes

## [18.2.4](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.3...%40pgsql%2Fquotes%4018.2.4) (2026-08-07)

**Note:** Version bump only for package @pgsql/quotes

## [18.2.3](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.2...%40pgsql%2Fquotes%4018.2.3) (2026-08-07)

**Note:** Version bump only for package @pgsql/quotes

## [18.2.2](https://github.com/constructive-io/pgsql-parser/compare/%40pgsql%2Fquotes%4018.2.1...%40pgsql%2Fquotes%4018.2.2) (2026-08-07)

**Note:** Version bump only for package @pgsql/quotes

## [18.2.1](https://github.com/constructive-io/pgsql-parser/compare/@pgsql/quotes@18.2.0...@pgsql/quotes@18.2.1) (2026-08-03)

**Note:** Version bump only for package @pgsql/quotes

# [18.2.0](https://github.com/constructive-io/pgsql-parser/compare/@pgsql/quotes@18.1.0...@pgsql/quotes@18.2.0) (2026-08-01)

**Note:** Version bump only for package @pgsql/quotes

# [18.1.0](https://github.com/constructive-io/pgsql-parser/compare/@pgsql/quotes@18.0.0...@pgsql/quotes@18.1.0) (2026-07-21)

**Note:** Version bump only for package @pgsql/quotes

# [18.0.0](https://github.com/constructive-io/pgsql-parser/compare/@pgsql/quotes@17.1.0...@pgsql/quotes@18.0.0) (2026-07-21)

### Features

- PostgreSQL 18 support (libpg-query 18.1.1, @pgsql/types 18) ([a8d5cfe](https://github.com/constructive-io/pgsql-parser/commit/a8d5cfef9422a873a90a5736551bae291bbdff47))

# 17.1.0 (2026-03-04)

### Features

- create @pgsql/quotes package for PostgreSQL identifier quoting and keyword classification ([3c263dd](https://github.com/constructive-io/pgsql-parser/commit/3c263dd4c13719090f32c2614916940efee45257))
