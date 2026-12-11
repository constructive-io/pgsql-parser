// Text fields from the PostgreSQL AST (packages/pgsql-types/src/types.ts) and
// PL/pgSQL AST (packages/plpgsql-deparser/src/types.ts). Not every use of a
// shared field such as "name" or "defname" is an identifier.
const identifierFields = new Set(`
  accessMethod access_method aliasname amname catalogname colname colnames column_name
  conname condname conditionname ctename cursor_name cycle_mark_column cycle_path_column
  database dbname defname defnamespace eventname extname fdwname fieldname funcname
  idxname indexcolname indexname indexspace label lang local_schema name names
  new_tablespacename newname newschema orig_tablespacename plan_name plname policy_name
  polname portalname priv_name pubname refname relname remote_schema resname returningNewAlias
  returningOldAlias rolename rulename savepoint_name schemaname search_seq_column
  server_name servername stxname subname tableSpace tableSpaceName tablespacename trigname typname
`.trim().split(/\s+/));

const stringMethods = new Set([
  'at', 'charAt', 'concat', 'filter', 'join', 'normalize', 'replace', 'replaceAll',
  'slice', 'substring', 'toLowerCase', 'toString', 'toUpperCase', 'trim',
]);
const wrappers = new Set([
  'ChainExpression', 'TSAsExpression', 'TSNonNullExpression',
  'TSSatisfiesExpression', 'TSTypeAssertion', 'SpreadElement',
]);

function memberName(node) {
  if (node.type !== 'MemberExpression') return undefined;
  return node.computed ? node.property.value : node.property.name;
}

function concatParts(node) {
  return node.type === 'BinaryExpression' && node.operator === '+'
    ? [...concatParts(node.left), ...concatParts(node.right)]
    : [node];
}

function startsQuote(value) {
  return typeof value === 'string' && value.startsWith('"');
}

function endsQuote(value) {
  return typeof value === 'string' && value.endsWith('"');
}

module.exports = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      raw: 'SQL output uses the AST field "{{field}}" without identifier quoting. Use QuoteUtils at the identifier boundary.',
      manual: 'Do not wrap interpolated values in double quotes. Use QuoteUtils.quoteIdentifierAlways (or a context-appropriate helper).',
      reason: 'A deparser-quoting-allow comment must be followed by "--" and a reason.',
    },
  },
  create(context) {
    const source = context.sourceCode;
    const allowed = new Set();
    const reported = new Map();

    function report(node, messageId, data) {
      // The exception belongs to the nearest statement (or the offending
      // expression on its own line), not the whole visitor.
      for (let ancestor = node; ancestor; ancestor = ancestor.parent) {
        if (allowed.has(ancestor.loc.start.line)) return;
        if (ancestor.type.endsWith('Statement') || ancestor.type.endsWith('Declaration')) break;
      }
      const messages = reported.get(node) ?? new Set();
      const key = data?.field ?? messageId;
      if (messages.has(key)) return;
      messages.add(key);
      reported.set(node, messages);
      context.report({ node, messageId, data });
    }

    function variableFor(node) {
      for (let scope = source.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(node.name);
        if (variable) return variable;
      }
    }

    function* returnValues(node) {
      if (!node || /Function/.test(node.type)) return;
      if (node.type === 'ReturnStatement') {
        yield node.argument;
        return;
      }
      for (const key of source.visitorKeys[node.type] ?? []) {
        const children = Array.isArray(node[key]) ? node[key] : [node[key]];
        for (const child of children) yield* returnValues(child);
      }
    }

    function checkOutput(node, seen = new Set(), sink = node, nested = false, mapInputs = new Map()) {
      if (!node || seen.has(node)) return;
      seen.add(node);
      const visit = (child, indirect = nested, inputs = mapInputs) => checkOutput(child, seen, sink, indirect, inputs);
      const raw = (field) => report(nested ? sink : node, 'raw', { field });

      if (wrappers.has(node.type)) {
        visit(node.expression ?? node.argument);
        return;
      }
      switch (node.type) {
      case 'MemberExpression': {
        const field = memberName(node);
        if (identifierFields.has(field)) raw(field);
        else if (field === 'String' || field === 'str' || field === 'sval' ||
            (node.computed && typeof field !== 'string')) visit(node.object);
        break;
      }
      case 'Identifier': {
        const variable = variableFor(node);
        visit(mapInputs.get(variable), true);
        for (const def of variable?.defs ?? []) {
          // Include object destructuring, including aliased properties.
          if (def.node.type === 'VariableDeclarator' || def.node.type === 'AssignmentPattern' ||
              def.type === 'Parameter') {
            const property = def.name.parent;
            const binding = property.type === 'AssignmentPattern' ? property.parent : property;
            if (binding.type === 'Property' && binding.parent.type === 'ObjectPattern') {
              const field = binding.computed ? binding.key.value : binding.key.name ?? binding.key.value;
              if (identifierFields.has(field)) raw(field);
            }
          }
        }
        for (const ref of variable?.references ?? []) {
          if (ref.identifier.range[0] < node.range[0] && ref.writeExpr) visit(ref.writeExpr, true);
        }
        break;
      }
      case 'ArrayExpression':
        node.elements.forEach(child => visit(child));
        break;
      case 'TemplateLiteral':
        node.expressions.forEach(child => visit(child));
        break;
      case 'AssignmentExpression':
        visit(node.right);
        break;
      case 'ConditionalExpression':
        visit(node.consequent);
        visit(node.alternate);
        break;
      case 'LogicalExpression':
        if (node.operator !== '&&') visit(node.left);
        visit(node.right);
        break;
      case 'BinaryExpression':
        if (node.operator === '+') {
          visit(node.left);
          visit(node.right);
        }
        break;
      case 'CallExpression': {
        const method = memberName(node.callee);
        if (stringMethods.has(method)) {
          visit(node.callee.object);
          if (method === 'concat') node.arguments.forEach(child => visit(child));
        } else if (method === 'map' || method === 'flatMap') {
          const callback = node.arguments[0];
          const param = callback?.params?.[0];
          if (param?.type === 'Identifier') {
            const inputs = new Map(mapInputs).set(variableFor(param), node.callee.object);
            const values = callback.expression ? [callback.body] : returnValues(callback.body);
            for (const value of values) checkOutput(value, seen, value, false, inputs);
          }
        } else if (['indent', 'parens'].includes(method) ||
            (method === 'unwrapList' && node.callee.object.name === 'ListUtils') ||
            (node.callee.type === 'Identifier' && node.callee.name === 'String')) {
          visit(node.arguments[0]);
        }
        // Other calls have no local value flow, including QuoteUtils and
        // dispatch to another visitor which is itself checked at its sinks.
        break;
      }
      }
    }

    function checkManual(node, parts) {
      // Diagnostic messages are not SQL.
      for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
        if (ancestor.type === 'ThrowStatement') return;
        if (ancestor.type.endsWith('Statement')) break;
      }
      for (let i = 1; i < parts.length - 1; i++) {
        if (endsQuote(parts[i - 1]) && parts[i] === undefined && startsQuote(parts[i + 1])) {
          report(node, 'manual');
          return;
        }
      }
    }

    return {
      Program() {
        for (const comment of source.getAllComments()) {
          const value = comment.value.trim();
          if (!/^deparser-quoting-allow\b/.test(value)) continue;
          if (/^deparser-quoting-allow\s+--\s+\S/.test(value)) {
            allowed.add(comment.loc.end.line + 1);
          } else {
            context.report({ loc: comment.loc, messageId: 'reason' });
          }
        }
      },
      ReturnStatement(node) {
        checkOutput(node.argument);
      },
      ArrowFunctionExpression(node) {
        if (node.expression) checkOutput(node.body);
      },
      CallExpression(node) {
        if (['push', 'unshift'].includes(memberName(node.callee))) {
          node.arguments.forEach(argument => checkOutput(argument));
        }
      },
      AssignmentExpression(node) {
        if (node.left.type === 'MemberExpression' && node.left.computed &&
            (node.operator === '=' || node.operator === '+=')) checkOutput(node.right);
      },
      TemplateLiteral(node) {
        const parts = node.quasis.flatMap(quasi => [quasi.value.cooked, undefined]);
        parts.pop();
        checkManual(node, parts);
      },
      BinaryExpression(node) {
        if (node.operator !== '+' || (node.parent.type === 'BinaryExpression' && node.parent.operator === '+')) return;
        checkManual(node, concatParts(node).map(part => part.type === 'Literal' ? part.value : undefined));
      },
    };
  },
};
