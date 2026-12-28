import { RuleTester } from 'eslint';

const parser = require('@typescript-eslint/parser');
const rule = require('../../../scripts/deparser-identifier-quoting.cjs');

new RuleTester({ languageOptions: { parser } }).run('deparser/identifier-quoting', rule, {
  valid: [
    'function render(node: RangeVar) { return QuoteUtils.quoteIdentifier(node.relname); }',
    'function render(node) { const { relname } = node; return QuoteUtils.quoteIdentifier(relname); }',
    'const render = node => node.funcname.map(part => QuoteUtils.quoteIdentifier(part.String.sval)).join(".");',
    'function render(node) { if (node.defname === "verbose") return "VERBOSE"; }',
    'function render(node) { return node.name ? "PRESENT" : ""; }',
    'function render(node) { return node.name.length; }',
    'const render = node => QuoteUtils.keywordOrIdentifier(node.storage_name, ["default"]);',
    'const render = node => QuoteUtils.quoteDottedName(node.name.split("."));',
    'function render(node) { const [label] = ["TYPE", node.name]; return label; }',
    'const render = node => node.objects.map(item => item.String.sval).join(", ");',
    `function render(sql) { return QuoteUtils.quoteIdentifier(sql.replace(/^"(.*)"$/, '$1')); }`,
    `function render(sql) { return sql.replace(/^"(.*)"$/, '"$1"'); }`,
    'function fail(name) { throw new Error(`Unknown "${name}"`); }',
    `function render(node) {
      // deparser-quoting-allow -- EXPLAIN option is a keyword
      return node.defname.toUpperCase();
    }`,
  ],
  invalid: [
    {
      code: 'function render(node) { output.push(node.relname); }',
      errors: [{ messageId: 'raw', data: { field: 'relname' } }],
    },
    {
      code: 'function render(node) { output.push("STORAGE", node.storage_name.toUpperCase()); }',
      errors: [{ messageId: 'raw', data: { field: 'storage_name' } }],
    },
    {
      code: 'function render(node) { const parts = node.name.split("."); return parts.join("."); }',
      errors: [{ messageId: 'raw', data: { field: 'name' } }],
    },
    {
      code: 'function render(node) { let value = ""; value = node.schemaname; return `SCHEMA ${value}`; }',
      errors: [{ messageId: 'raw', data: { field: 'schemaname' } }],
    },
    {
      code: 'function render({ aliasname: alias }) { return "AS " + alias; }',
      errors: [{ messageId: 'raw', data: { field: 'aliasname' } }],
    },
    {
      code: 'const render = node => node.funcname[0].String.sval;',
      errors: [{ messageId: 'raw', data: { field: 'funcname' } }],
    },
    {
      code: 'const render = node => node.funcname.map(part => part.String.sval).join(".");',
      errors: [{ messageId: 'raw', data: { field: 'funcname' } }],
    },
    {
      code: 'function render(node) { const names = node.names.map(item => item.String.sval); const [, type] = names; return type; }',
      errors: [{ messageId: 'raw', data: { field: 'names' } }],
    },
    {
      code: 'function render(node) { const [, name] = ["TYPE", node.name]; return name; }',
      errors: [{ messageId: 'raw', data: { field: 'name' } }],
    },
    {
      code: 'const render = node => ListUtils.unwrapList(node.funcname.List.items).map(item => item.String.sval).join(".");',
      errors: [{ messageId: 'raw', data: { field: 'funcname' } }],
    },
    {
      code: 'function render(node) { const listItems = ListUtils.unwrapList(node.names.List.items); return `TYPE ${listItems[0].String.sval}`; }',
      errors: [{ messageId: 'raw', data: { field: 'names' } }],
    },
    {
      code: `function render(node) {
        const quoted = QuoteUtils.quoteIdentifier(node.name);
        const stripped = quoted.replace(/^"(.*)"$/, '$1');
        return "TYPE " + stripped;
      }`,
      errors: [{ messageId: 'strip' }],
    },
    {
      code: 'const render = node => context.parens(node["colname"]);',
      errors: [{ messageId: 'raw', data: { field: 'colname' } }],
    },
    {
      code: 'function render(name) { return `TABLE "${name}"`; }',
      errors: [{ messageId: 'manual' }],
    },
    {
      code: 'const render = name => \'TABLE "\' + name + \'"\';',
      errors: [{ messageId: 'manual' }],
    },
    {
      code: `function render(node) {
        // deparser-quoting-allow --
        return node.relname;
      }`,
      errors: [{ messageId: 'reason' }, { messageId: 'raw' }],
    },
    {
      code: `function render(node) {
        // deparser-quoting-allow -- This field contains an option keyword
        output.push(node.defname);
        output.push(node.colname);
      }`,
      errors: [{ messageId: 'raw', data: { field: 'colname' } }],
    },
  ],
});
