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
