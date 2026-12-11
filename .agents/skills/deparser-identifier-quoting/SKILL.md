---
name: deparser-identifier-quoting
description: Preserve PostgreSQL identifiers when emitting SQL or PL/pgSQL from an AST. Use when changing or reviewing a deparser visitor or fixing an identifier-quoting lint finding.
---

# Deparser identifier quoting

AST identifiers are decoded values, not SQL text. **Pass every identifier
through `QuoteUtils` from `@pgsql/quotes` at the output boundary.** Never
interpolate a raw identifier or add double quotes yourself: embedded quotes,
case folding, punctuation, and grammar keywords all affect reparsing. Add a
QuoteUtils helper if the grammar needs a new quoting context.

| SQL position | QuoteUtils method |
|---|---|
| Standalone name or first part | `quoteIdentifier(name)` |
| After a dot | `quoteIdentifierAfterDot(name)` |
| Two-part or multi-part name | `quoteQualifiedIdentifier(schema, name)` / `quoteDottedName(parts)` |
| Type-name grammar | `quoteIdentifierTypeName(name)` / `quoteTypeDottedName(parts)` |
| Identifier followed by a type | `quoteIdentifierBeforeType(name)` |
| Force quoting | `quoteIdentifierAlways(name)` |

For typed identifiers such as column definitions, function parameters, and
typed column aliases, use `quoteIdentifierBeforeType`. PostgreSQL can treat
the otherwise unreserved words `without`, `nulls`, and `format` as lookahead
tokens before particular type names. The helper forces quotes for those words.
Do not apply type-name rules to the name of the column or parameter itself.

Build qualified names from their AST parts, not by splitting a decoded name
on dots or quoting a whole assembled name. Distinguish identifiers from SQL
keywords, operators, already deparsed fragments, and string literals; for
string literals use `QuoteUtils.escape` or `QuoteUtils.formatEString`.

## Guard and regression tests

Run `pnpm lint:deparser-quoting` at the repo root. The ESLint rule checks both
deparser packages for known identifier fields flowing into returns and output
buffers (including through local aliases), and for manual double-quote
wrapping in string concatenations or template literals. It is not a full
data-flow analysis: review new identifier fields and paths through helpers.

If a flagged value is **not** an identifier (for example, an AST option
emitted as a grammar keyword), put a reason directly above the flagged
expression or statement:

```typescript
// deparser-quoting-allow -- Boolean role options are grammar keywords.
return node.defname.toUpperCase();
```

Do not waive unquoted identifiers. Add kitchen-sink fixtures that reparse to
the original AST, including mixed case, embedded double quotes, or a
context-sensitive keyword as appropriate. Regenerate with
`pnpm --filter pgsql-deparser run kitchen-sink` (SQL) or
`pnpm --filter plpgsql-deparser run fixtures` (PL/pgSQL).
