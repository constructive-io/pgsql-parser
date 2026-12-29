import { keywordKindOf, QuoteUtils } from '@pgsql/quotes';
import { Node } from '@pgsql/types';
import * as t from '@pgsql/types';

import { keywordValue, validateOptionName } from '../utils/keywords';
import { ListUtils } from '../utils/list-utils';
import { nameOf, stringValue } from '../utils/node-utils';
import { OBJECT_TYPE_KEYWORDS } from '../utils/object-type-keywords';
import { SqlFormatter } from '../utils/sql-formatter';
import { DeparserContext } from './base';
import { isVisitedNodeTag } from './node-tags';

export const sequenceOptionNames = [
  'as', 'cache', 'cycle', 'increment', 'logged', 'maxvalue', 'minvalue',
  'owned_by', 'restart', 'sequence_name', 'start', 'unlogged',
];

const roleOptionNames = [
  'addroleto', 'adminmembers', 'bypassrls', 'canlogin', 'connectionlimit', 'createdb', 'createrole',
  'inherit', 'isreplication', 'password', 'rolemembers', 'superuser', 'sysid', 'validUntil',
];

const functionOptionNames = [
  'as', 'cost', 'language', 'leakproof', 'parallel', 'rows', 'security', 'set',
  'strict', 'support', 'transform', 'volatility', 'window',
];

const statementOptionNames = new Map<string, readonly string[]>([
  ['CreateSeqStmt', sequenceOptionNames],
  ['AlterSeqStmt', sequenceOptionNames],
  ['CreateRoleStmt', roleOptionNames],
  ['AlterRoleStmt', roleOptionNames],
  ['CreateFunctionStmt', functionOptionNames],
  ['AlterFunctionStmt', functionOptionNames],
  ['CreateExtensionStmt', ['cascade', 'new_version', 'schema']],
  ['AlterExtensionStmt', ['new_version', 'schema']],
]);

function validateOperatorName(name: string): string {
  if (!name || /[^~!@#%^&|`?+\-*/<>=]/.test(name) || name.includes('--') || name.includes('/*') ||
      (name.length > 1 && /[+-]$/.test(name) && !/[~!@#%^&|`?]/.test(name))) {
    throw new Error('Invalid operator name');
  }
  return name;
}

export interface DeparserOptions {
  newline?: string;
  tab?: string;
  // Function body delimiter options
  functionDelimiter?: string;  // Default: '$$'
  // Alternative delimiter when the default is found in the body
  functionDelimiterFallback?: string;  // Default: '$EOFCODE$'
  pretty?: boolean;  // Default: true
}

/**
 * Deparser - Converts PostgreSQL AST nodes back to SQL strings
 *
 * Entry Points:
 * 1. ParseResult (from libpg-query) - The complete parse result
 *    Structure: { version: number, stmts: RawStmt[] }
 *    Note: stmts is "repeated RawStmt" in protobuf, so array contains RawStmt
 *    objects inline (not wrapped as { RawStmt: ... } nodes)
 *    Example: { version: 170004, stmts: [{ stmt: {...}, stmt_len: 32 }] }
 *
 * 2. Wrapped ParseResult - When explicitly wrapped as a Node
 *    Structure: { ParseResult: { version: number, stmts: RawStmt[] } }
 *
 * 3. Wrapped RawStmt - When explicitly wrapped as a Node
 *    Structure: { RawStmt: { stmt: Node, stmt_len?: number } }
 *
 * 4. Array of Nodes - Multiple statements to deparse
 *    Can be: Node[] (e.g., SelectStmt, InsertStmt, etc.)
 *
 * 5. Single Node - Individual statement node
 *    Example: { SelectStmt: {...} }, { InsertStmt: {...} }, etc.
 *
 * The deparser automatically detects bare ParseResult objects for backward
 * compatibility and wraps them internally for consistent processing.
 */
function formatBitString(bsval: string): string {
  const quote = (value: string) => value.replace(/'/g, "''");
  if (/^x[0-9A-Fa-f]*$/.test(bsval)) {
    return `x'${bsval.substring(1)}'`;
  }
  if (bsval.startsWith('b')) {
    return `b'${quote(bsval.substring(1))}'`;
  }
  return `b'${quote(bsval)}'`;
}

// A dollar-quoted body ends at the first occurrence of its tag, including one
// formed by the body's trailing characters plus the closing tag (`...$` + `$$`).
function dollarTagConflicts(body: string, tag: string): boolean {
  return (body + tag).indexOf(tag) < body.length;
}

const NUMERIC_LITERAL = /^[+-]?(?:0[xX](?:_?[0-9A-Fa-f])+|0[oO](?:_?[0-7])+|0[bB](?:_?[01])+|(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?)$/;

function formatInteger(ival: unknown): string {
  const value = String(ival);
  if (!/^[+-]?\d+$/.test(value)) {
    throw new Error(`Invalid integer literal: ${value}`);
  }
  return value;
}

function formatNumeric(fval: unknown): string {
  const value = String(fval);
  if (!NUMERIC_LITERAL.test(value)) {
    throw new Error(`Invalid numeric literal: ${value}`);
  }
  return value;
}

// A_Const value fields: how each prints, and what an empty value means (protobuf drops zero values)
const constFields: [string, (value: unknown) => string, string][] = [
  ['ival', formatInteger, '0'],
  ['fval', formatNumeric, '0.0'],
  ['sval', value => QuoteUtils.formatEString(String(value)), "''"],
  ['boolval', value => (value ? 'true' : 'false'), 'false'],
  ['bsval', value => formatBitString(String(value)), "''"],
];

const wrappedConstFields: [string, string, (value: unknown) => string][] = [
  ['Integer', 'ival', formatInteger],
  ['Float', 'fval', formatNumeric],
  ['String', 'sval', value => QuoteUtils.escape(String(value))],
  ['Boolean', 'boolval', value => (value ? 'true' : 'false')],
  ['BitString', 'bsval', value => formatBitString(String(value))],
];

// Dispatch, value nodes, names and option helpers shared by every area
export abstract class CoreVisitors {
  protected options: DeparserOptions;

  constructor(opts: DeparserOptions = {}) {
    this.options = {
      functionDelimiter: '$$',
      functionDelimiterFallback: '$EOFCODE$',
      ...opts
    };
  }

  protected createContext(): DeparserContext {
    const formatter = new SqlFormatter(this.options.newline, this.options.tab, this.options.pretty);
    return new DeparserContext({ formatter, prettyMode: this.options.pretty });
  }

  /**
   * Get the appropriate function delimiter based on the body content
   * @param body The function body to check
   * @returns The delimiter to use
   */
  protected getFunctionDelimiter(body: string): string {
    const delimiter = this.options.functionDelimiter || '$$';
    if (!dollarTagConflicts(body, delimiter)) {
      return delimiter;
    }
    const fallback = this.options.functionDelimiterFallback || '$EOFCODE$';
    if (!dollarTagConflicts(body, fallback)) {
      return fallback;
    }
    const base = fallback.slice(0, -1);
    let counter = 1;
    while (dollarTagConflicts(body, `${base}${counter}$`)) {
      counter++;
    }
    return `${base}${counter}$`;
  }

  protected getObjectTypeKeyword(objectType: string): string {
    if (!Object.prototype.hasOwnProperty.call(OBJECT_TYPE_KEYWORDS, objectType)) {
      throw new Error(`Unsupported objectType: ${objectType}`);
    }
    return OBJECT_TYPE_KEYWORDS[objectType as t.ObjectType];
  }

  deparse(node: Node, context?: DeparserContext): string | null {
    if (node == null) {
      return null;
    }
    
    if (!context) {
      context = this.createContext();
    }

    if (typeof node === 'number' || node instanceof Number) {
      return node.toString();
    }

    try {
      return this.visit(node, context);
    } catch (error) {
      const nodeType = Object.keys(node)[0];
      throw new Error(`Error deparsing ${nodeType}: ${(error as Error).message}`);
    }
  }

  visit(node: Node, context?: DeparserContext): string {
    if (!context) {
      context = this.createContext();
    }
    
    const keys = Object.keys(node);

    // Handle empty objects
    if (keys.length === 0) {
      return '';
    }

    if (keys.length !== 1) {
      throw new Error(`Deparser expects a node with a single type key, got: ${keys.join(', ')}`);
    }

    const nodeType = keys[0];
    if (!isVisitedNodeTag(nodeType)) {
      throw new Error(`Deparser does not handle node type: ${nodeType}`);
    }

    const nodeData = (node as Record<string, unknown>)[nodeType];
    if (nodeData == null || typeof nodeData !== 'object') {
      throw new Error(`Deparser expects an object for node type: ${nodeType}`);
    }

    // The visitors live in the subclasses; Deparser implements NodeVisitors
    const visitors = this as unknown as Record<string, (data: unknown, context: DeparserContext) => string>;
    const visitor = visitors[nodeType];
    return visitor.call(this, nodeData, context);
  }

  protected getNodeType(node: Node): string {
    return Object.keys(node)[0];
  }

  protected getNodeData(node: Node): any {
    const keys = Object.keys(node);
    if (keys.length === 1 && typeof (node as any)[keys[0]] === 'object') {
      return (node as any)[keys[0]];
    }
    return node;
  }

  protected deparseOperatorName(name: t.Node[], _context: DeparserContext): string {
    const parts = ListUtils.unwrapList(name);
    const operator = this.qualifiedOperatorName(parts);
    return parts.length > 1 ? `OPERATOR(${operator})` : operator;
  }

  A_Const(node: t.A_Const, context: DeparserContext): string {
    const fields: Record<string, unknown> = { ...node };
    for (const [field, format, empty] of constFields) {
      const value = fields[field];
      if (value === undefined) {
        continue;
      }
      if (value === null) {
        return 'NULL';
      }
      if (typeof value !== 'object') {
        return format(value);
      }
      // { sval: { sval } } or { sval: { String: { sval } } }
      const nested = value as Record<string, Record<string, unknown> | undefined>;
      const inner = nested[field] ?? nested.String?.[field];
      if (inner !== undefined) {
        return format(inner);
      }
      if (Object.keys(value).length === 0) {
        return empty;
      }
      break;
    }

    // Hand-built nodes in the older wrapped shape: { val: { Integer: { ival } } } or { Integer: { ival } }
    const wrapped: Record<string, unknown> = { ...fields, ...(fields.val as object) };
    for (const [tag, field, format] of wrappedConstFields) {
      const value = wrapped[tag];
      if (value === undefined) {
        continue;
      }
      const inner = value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[field] : undefined;
      if (inner !== undefined) {
        return format(inner);
      }
      if (fields[tag] !== undefined && tag !== 'BitString') {
        return format(value);
      }
    }

    if (node.isnull === true || Object.keys(node).length === 0) {
      return 'NULL';
    }

    throw new Error(`A_Const: unsupported constant: ${JSON.stringify(node)}`);
  }

  ColumnRef(node: t.ColumnRef, context: DeparserContext): string {
    const fields = ListUtils.unwrapList(node.fields);
    return fields.map(field => {
      if (field.String) {
        return QuoteUtils.quoteIdentifier(nameOf(field));
      } else if (field.A_Star) {
        return '*';
      }
      return this.visit(field, context);
    }).join('.');
  }

  Alias(node: t.Alias, context: DeparserContext): string {
    const name = node.aliasname;
    const output: string[] = [];

    if (node.colnames) {
      const colnames = ListUtils.unwrapList(node.colnames);
      const quotedColnames = colnames.map(col => QuoteUtils.quoteIdentifier(col.String.sval || ''));
      output.push('AS', QuoteUtils.quoteIdentifier(name) + context.parens(quotedColnames.join(', ')));
    } else {
      output.push('AS', QuoteUtils.quoteIdentifier(name));
    }

    return output.join(' ');
  }

  RangeVar(node: t.RangeVar, context: DeparserContext): string {
    const output: string[] = [];
    // Handle ONLY keyword for inheritance control (but not for type definitions, ALTER TYPE, or CREATE FOREIGN TABLE)
    if (node && (!('inh' in node) || node.inh === undefined) &&
        context.parentNodeType !== 'CompositeTypeStmt' &&
        (context.parentNodeType !== 'AlterTypeStmt' && context.objtype !== 'OBJECT_TYPE') &&
        context.parentNodeType !== 'CreateForeignTableStmt') {
      output.push('ONLY');
    }

    let tableName = '';
    if (node.catalogname) {
      tableName = QuoteUtils.quoteIdentifier(node.catalogname);
      if (node.schemaname) {
        tableName += '.' + QuoteUtils.quoteIdentifierAfterDot(node.schemaname);
      }
      tableName += '.' + QuoteUtils.quoteIdentifierAfterDot(node.relname);
    } else if (node.schemaname) {
      tableName = QuoteUtils.quoteQualifiedIdentifier(node.schemaname, node.relname);
    } else {
      tableName = QuoteUtils.quoteIdentifier(node.relname);
    }
    output.push(tableName);

    if (node.alias) {
      const aliasStr = this.Alias(node.alias, context);
      output.push(aliasStr);
    }

    const result = output.join(' ');

    return result;
  }

  A_Star(node: t.A_Star, context: DeparserContext): string {
    return '*';
  }

  protected preserveOperatorDefElemCase(defName: string): string {
    const caseMap: { [key: string]: string } = {
      leftarg: 'Leftarg',
      rightarg: 'Rightarg',
      procedure: 'Procedure',
      function: 'Function',
      commutator: 'Commutator',
      negator: 'Negator',
      restrict: 'Restrict',
      join: 'Join',
      hashes: 'Hashes',
      merges: 'Merges'
    };

    return caseMap[defName.toLowerCase()] || defName;
  }

  String(node: t.String, context: DeparserContext): string {
    if (context.isStringLiteral || context.isEnumValue) {
      return QuoteUtils.formatEString(node.sval || '');
    }

    const value = node.sval || '';

    if (context.parentNodeType === 'DefElem') {
      return value;
    }

    if (context.parentNodeType === 'ObjectWithArgs') {
      // Check if this is a pure operator symbol (only operator characters, no alphanumeric)
      const pureOperatorRegex = /^[+\-*/<>=~!@#%^&|`?]+$/;
      if (pureOperatorRegex.test(value)) {
        return value; // Don't quote pure operator symbols like "=" or "-"
      }
    }

    return QuoteUtils.quoteIdentifier(value);
  }

  Integer(node: t.Integer, context: DeparserContext): string {
    return node.ival === undefined || node.ival === null ? '0' : formatInteger(node.ival);
  }

  Float(node: t.Float, context: DeparserContext): string {
    return node.fval ? formatNumeric(node.fval) : '0.0';
  }

  Boolean(node: t.Boolean, context: DeparserContext): string {
    return node.boolval ? 'true' : 'false';
  }

  BitString(node: t.BitString, context: DeparserContext): string {
    return formatBitString(node.bsval);
  }

  List(node: t.List, context: DeparserContext): string {
    if (!node.items || node.items.length === 0) {
      return '';
    }
    return node.items.map(item => this.visit(item, context)).join(', ');
  }

  private tableOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    // WITH clause options - no quotes, compact formatting
    const relOptName = node.defnamespace
      ? `${QuoteUtils.quoteIdentifier(node.defnamespace)}.${QuoteUtils.quoteIdentifier(node.defname)}`
      : QuoteUtils.quoteIdentifier(node.defname);
    // For numeric values, use the raw value without quotes
    if (node.arg && this.getNodeType(node.arg) === 'Integer') {
      const integerData = this.getNodeData(node.arg);
      return `${relOptName}=${formatInteger(integerData.ival)}`;
    }
    return `${relOptName}=${this.formatOptionValue(node.arg, argValue)}`;
  }

  Null(_node: object, _context: DeparserContext): string {
    return 'NULL';
  }

  ParamRef(node: t.ParamRef, context: DeparserContext): string {
    return `$${node.number}`;
  }

  private viewOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    // WITH options - don't quote numeric values
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    if (typeof argValue === 'string' && /^\d+$/.test(argValue)) {
      return `${quotedDefname}=${argValue}`;
    }
    const quotedValue = typeof argValue === 'string'
      ? QuoteUtils.escape(argValue)
      : argValue;
    return `${quotedDefname} = ${quotedValue}`;
  }

  private indexOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    // WITH clause options - no quotes, compact formatting
    return `${QuoteUtils.quoteIdentifierAfterDot(node.defname)}=${this.formatOptionValue(node.arg, argValue)}`;
  }

  private indexElemOption(node: t.DefElem, context: DeparserContext): string {
    // opclassopts - preserve string values as strings
    if (node.arg && this.getNodeType(node.arg) === 'String') {
      const stringData = this.getNodeData(node.arg);
      return `${QuoteUtils.quoteIdentifierAfterDot(node.defname)}=${QuoteUtils.escape(stringData.sval)}`;
    }
    return `${QuoteUtils.quoteIdentifierAfterDot(node.defname)}=${this.formatOptionValue(node.arg, this.visit(node.arg, context.spawn('DefElem')))}`;
  }

  RoleSpec(node: t.RoleSpec, context: DeparserContext): string {
    if (node.rolename) {
      return QuoteUtils.quoteIdentifier(node.rolename);
    }

    switch (node.roletype) {
    case 'ROLESPEC_PUBLIC':
      return 'PUBLIC';
    case 'ROLESPEC_CURRENT_USER':
      return 'CURRENT_USER';
    case 'ROLESPEC_SESSION_USER':
      return 'SESSION_USER';
    case 'ROLESPEC_CURRENT_ROLE':
      return 'CURRENT_ROLE';
    default:
      return 'PUBLIC';
    }
  }

  private copyOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    const optName = quotedDefname === node.defname ? quotedDefname.toUpperCase() : quotedDefname;
    const copyArgType = this.getNodeType(node.arg);
    if (copyArgType === 'Boolean' && this.getNodeData(node.arg).boolval !== false) {
      return optName;
    }
    if (copyArgType === 'List') {
      const items = ListUtils.unwrapList(this.getNodeData(node.arg).items)
        .map(item => this.visit(item, context));
      return `${optName} (${items.join(', ')})`;
    }
    if (copyArgType === 'String') {
      const sval: string = this.getNodeData(node.arg).sval;
      if (node.defname === 'format') {
        // COPY accepts nonreserved words (including binary) or string literals.
        const value = sval && QuoteUtils.quoteIdentifierTypeName(sval) === sval
          ? sval
          : QuoteUtils.formatEString(sval);
        return `${optName} ${value}`;
      }
      return `${optName} ${QuoteUtils.escape(sval)}`;
    }
    return `${optName} ${argValue}`;
  }

  private relOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    const optionName = node.defnamespace
      ? `${QuoteUtils.quoteIdentifier(node.defnamespace)}.${QuoteUtils.quoteIdentifier(node.defname)}`
      : QuoteUtils.quoteIdentifier(node.defname);
    if (node.arg && this.getNodeType(node.arg) === 'TypeName') {
      return `${optionName} = ${argValue}`;
    }
    return `${optionName} = ${this.formatOptionValue(node.arg, argValue)}`;
  }

  private functionOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    if (node.defname === 'as') {
      // Handle List type (multiple function body strings)
      if (node.arg && (node.arg as any).List) {
        const listNode = (node.arg as any).List;
        const listItems = listNode.items || [];
        const bodyParts = listItems.map((item: any) => {
          if (item.String) {
            return item.String.sval;
          }
          return this.visit(item, context);
        });

        if (bodyParts.length === 1) {
          const body = bodyParts[0];
          const delimiter = this.getFunctionDelimiter(body);
          return `AS ${delimiter}${body}${delimiter}`;
        } else {
          return `AS ${bodyParts.map((part: string) => {
            const delimiter = this.getFunctionDelimiter(part);
            return `${delimiter}${part}${delimiter}`;
          }).join(', ')}`;
        }
      }
      // Handle Array type (legacy support)
      else if (Array.isArray(argValue)) {
        const bodyParts = argValue;
        if (bodyParts.length === 1) {
          const body = bodyParts[0];
          const delimiter = this.getFunctionDelimiter(body);
          return `AS ${delimiter}${body}${delimiter}`;
        } else {
          return `AS ${bodyParts.map(part => {
            const delimiter = this.getFunctionDelimiter(part);
            return `${delimiter}${part}${delimiter}`;
          }).join(', ')}`;
        }
      }
      // Handle String type (single function body)
      else {
        const delimiter = this.getFunctionDelimiter(argValue);
        return `AS ${delimiter}${argValue}${delimiter}`;
      }
    }
    if (node.defname === 'language') {
      return `LANGUAGE ${QuoteUtils.quoteIdentifier(argValue)}`;
    }
    if (node.defname === 'parallel') {
      return `PARALLEL ${QuoteUtils.quoteIdentifier(argValue)}`;
    }
    if (node.defname === 'support' && 'List' in node.arg) {
      const parts = ListUtils.unwrapList(node.arg.List.items).map(item => item.String.sval);
      return `SUPPORT ${QuoteUtils.quoteDottedName(parts)}`;
    }
    if (node.defname === 'volatility') {
      return keywordValue(stringValue(node.arg), ['IMMUTABLE', 'STABLE', 'VOLATILE'], 'function volatility');
    }
    if (node.defname === 'strict') {
      return argValue === 'true' ? 'STRICT' : 'CALLED ON NULL INPUT';
    }
    if (node.defname === 'security') {
      return argValue === 'true' ? 'SECURITY DEFINER' : 'SECURITY INVOKER';
    }
    if (node.defname === 'leakproof') {
      return argValue === 'true' ? 'LEAKPROOF' : 'NOT LEAKPROOF';
    }
    if (node.defname === 'cost') {
      return `COST ${argValue}`;
    }
    if (node.defname === 'rows') {
      return `ROWS ${argValue}`;
    }
    if (node.defname === 'window') {
      return argValue === 'true' ? 'WINDOW' : '';
    }
    if (node.defname === 'set') {
      return this.visit(node.arg, context);
    }
    // deparser-quoting-allow -- Function alteration attributes are grammar keywords.
    return `${node.defname.toUpperCase()} ${argValue}`;
  }

  private roleOption(node: t.DefElem, context: DeparserContext): string {
    if (node.defname === 'password') {
      if (!node.arg) {
        return 'PASSWORD NULL';
      }
      return `PASSWORD ${this.quoteDefElemArg(node.arg, this.optionArg(node, context))}`;
    }
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    if (node.defname === 'rolemembers') {
      // Handle List of RoleSpec nodes for GROUP statements
      if (node.arg && this.getNodeType(node.arg) === 'List') {
        const listData = this.getNodeData(node.arg);
        const listItems = ListUtils.unwrapList(listData.items);
        const roleNames = listItems.map(item => this.visit(item, context));

        if (context.parentNodeType === 'CreateRoleStmt') {
          return `ROLE ${roleNames.join(', ')}`;
        } else {
          // AlterRoleStmt - use ADD USER syntax
          return `ADD USER ${roleNames.join(', ')}`;
        }
      }
    }
    if (node.defname === 'addroleto') {
      // Handle List of RoleSpec nodes for IN ROLE statements
      if (node.arg && this.getNodeType(node.arg) === 'List') {
        const listData = this.getNodeData(node.arg);
        const listItems = ListUtils.unwrapList(listData.items);
        const roleNames = listItems.map(item => this.visit(item, context));
        return `IN ROLE ${roleNames.join(', ')}`;
      }
    }

    if (node.defname === 'validUntil') {
      const quotedValue = this.quoteDefElemArg(node.arg, argValue);
      return `VALID UNTIL ${quotedValue}`;
    }

    if (node.defname === 'adminmembers') {
      return `ADMIN ${argValue}`;
    }

    if (node.defname === 'connectionlimit') {
      return `CONNECTION LIMIT ${argValue}`;
    }

    if (node.defname === 'sysid') {
      return `SYSID ${argValue}`;
    }

    if (String(argValue) === 'true') {
      // Handle special cases where the positive form has a different name
      if (node.defname === 'isreplication') {
        return 'REPLICATION';
      }
      if (node.defname === 'canlogin') {
        return 'LOGIN';
      }
      // deparser-quoting-allow -- Boolean role options are grammar keywords.
      return node.defname.toUpperCase();
    } else if (String(argValue) === 'false') {
      // Handle special cases where the negative form has a different name
      if (node.defname === 'canlogin') {
        return 'NOLOGIN';
      }
      if (node.defname === 'isreplication') {
        return 'NOREPLICATION';
      }
      // deparser-quoting-allow -- Boolean role options are grammar keywords.
      return `NO${node.defname.toUpperCase()}`;
    }

    return this.defaultOption(node, argValue);
  }

  DefElem(node: t.DefElem, context: DeparserContext): string {
    const allowedNames = statementOptionNames.get(context.parentNodeType);
    if (allowedNames) {
      validateOptionName(node.defname, allowedNames);
    }
    if (!node.defname) {
      return '';
    }
    if (context.alterColumnOptions || context.alterTableOptions) {
      return this.genericOption(node, context);
    }

    // Each statement formats its own options; the formatter lives next to the statement.
    switch (context.parentNodeType) {
    case 'DefineStmt':
      return this.defineStmtOption(node, context);
    case 'IndexElem':
      return this.indexElemOption(node, context);
    case 'CreateFdwStmt':
    case 'AlterFdwStmt':
    case 'CreateForeignServerStmt':
    case 'AlterForeignServerStmt':
    case 'CreateUserMappingStmt':
    case 'AlterUserMappingStmt':
    case 'ColumnDef':
    case 'CreateForeignTableStmt':
    case 'ImportForeignSchemaStmt':
      return this.genericOption(node, context);
    case 'CreateSeqStmt':
    case 'AlterSeqStmt':
      return this.sequenceOption(node, context);
    case 'CreateRoleStmt':
    case 'AlterRoleStmt':
      return this.roleOption(node, context);
    case 'AlterOperatorStmt':
      return this.alterOperatorOption(node, context);
    case 'CreatedbStmt':
    case 'DropdbStmt':
      return this.databaseOption(node, context);
    case 'ExplainStmt':
      return this.explainOption(node, context);
    case 'DoStmt':
      return this.doOption(node, context);
    case 'CreateFunctionStmt':
    case 'AlterFunctionStmt':
      return this.functionOption(node, context);
    case 'CreateExtensionStmt':
    case 'AlterExtensionStmt':
      return this.extensionOption(node, context);
    case 'IndexStmt':
      return this.indexOption(node, context);
    case 'CreateStmt':
      return this.tableOption(node, context);
    case 'CreateEventTrigStmt':
      return this.eventTriggerOption(node, context);
    case 'AlterTableCmd':
    case 'AlterTableStmt':
      return this.relOption(node, context);
    case 'ViewStmt':
      return this.viewOption(node, context);
    case 'CopyStmt':
      return this.copyOption(node, context);
    }

    if (!node.arg) {
      return this.bareOption(node);
    }
    return this.defaultOption(node, this.optionArg(node, context));
  }

  private optionArg(node: t.DefElem, context: DeparserContext): string {
    return this.visit(node.arg, context.spawn('DefElem'));
  }

  // name = value
  private defaultOption(node: t.DefElem, argValue: string): string {
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    const argType = this.getNodeType(node.arg);
    if (argType === 'TypeName' || argType === 'Integer' || argType === 'Float' || argType === 'Boolean') {
      return `${quotedDefname} = ${argValue}`;
    }
    const quotedValue = typeof argValue === 'string'
      ? QuoteUtils.escape(argValue)
      : argValue;
    return `${quotedDefname} = ${quotedValue}`;
  }

  // An option with no value
  private bareOption(node: t.DefElem): string {
    if (node.defnamespace) {
      return `${QuoteUtils.quoteIdentifier(node.defnamespace)}.${QuoteUtils.quoteIdentifier(node.defname)}`;
    }
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    return quotedDefname === node.defname ? quotedDefname.toUpperCase() : quotedDefname;
  }

  protected deparseRelOptions(options: Node[], context: DeparserContext): string {
    const entries = ListUtils.unwrapList(options).map(option => {
      if (!option.DefElem) {
        return this.visit(option, context);
      }
      const { defnamespace, defname, arg } = option.DefElem as t.DefElem;
      const name = QuoteUtils.quoteQualifiedIdentifier(defnamespace, defname ?? '');
      if (!arg) {
        return name;
      }
      const value = 'String' in arg
        ? QuoteUtils.formatEString(arg.String.sval ?? '')
        : this.visit(arg, context.spawn('DefElem'));
      return `${name} = ${value}`;
    });
    return context.parens(entries.join(', '));
  }

  private extensionOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    // AlterExtensionStmt specific cases
    if (context.parentNodeType === 'AlterExtensionStmt') {
      if (node.defname === 'new_version') {
        // argValue is unquoted due to DefElem context, so we need to quote it
        const quotedValue = this.quoteDefElemArg(node.arg, argValue);
        return `TO ${quotedValue}`;
      }
      if (node.defname === 'schema') {
        return `SET SCHEMA ${QuoteUtils.quoteIdentifier(argValue)}`;
      }
    }

    // CreateExtensionStmt cases (schema, version, etc.)
    if (node.defname === 'cascade') {
      return argValue === 'true' ? 'CASCADE' : '';
    }
    if (node.defname === 'new_version') {
      return `VERSION ${this.quoteDefElemArg(node.arg, argValue)}`;
    }
    if (node.defname === 'schema') {
      return `SCHEMA ${QuoteUtils.quoteIdentifier(argValue)}`;
    }

    return this.defaultOption(node, argValue);
  }

  // Options written as "name value": FDW, foreign server, user mapping, foreign table and column OPTIONS (...)
  private genericOption(node: t.DefElem, context: DeparserContext): string {
    if (['handler', 'validator'].includes(node.defname)) {
      const keyword = node.defname === 'handler' ? 'HANDLER' : 'VALIDATOR';
      if (!node.arg) {
        return `NO ${keyword}`;
      }
      return `${keyword} ${this.visit(node.arg, context)}`;
    }
    if (node.arg) {
      const value = this.quoteDefElemArg(node.arg, this.optionArg(node, context));
      const name = QuoteUtils.quoteIdentifier(node.defname);
      if (node.defaction === 'DEFELEM_ADD') {
        return `ADD ${name} ${value}`;
      } else if (node.defaction === 'DEFELEM_DROP') {
        return `DROP ${name}`;
      } else if (node.defaction === 'DEFELEM_SET') {
        return `SET ${name} ${value}`;
      }
      return `${name} ${value}`;
    }
    if (node.defaction === 'DEFELEM_DROP') {
      return `DROP ${QuoteUtils.quoteIdentifier(node.defname)}`;
    }
    return this.bareOption(node);
  }

  protected qualifiedOperatorName(objname: t.Node[]): string {
    const names = ListUtils.unwrapList(objname).map(item => item?.String?.sval ?? item?.String?.str);
    const operator = validateOperatorName(names.pop());
    return [...names.map(name => QuoteUtils.quoteIdentifier(name)), operator].join('.');
  }

  private doOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    if (node.defname === 'as') {
      if (Array.isArray(argValue)) {
        const bodyParts = argValue;
        const body = bodyParts.join('');
        const delimiter = this.getFunctionDelimiter(body);
        return `${delimiter}${body}${delimiter}`;
      } else {
        const delimiter = this.getFunctionDelimiter(argValue);
        return `${delimiter}${argValue}${delimiter}`;
      }
    }
    return '';
  }

  private generateUniqueDollarTag(content: string): string {
    // Check if content contains nested dollar quotes
    const dollarQuotePattern = /\$[a-zA-Z0-9_]*\$/g;
    const matches = content.match(dollarQuotePattern) || [];

    if (matches.length === 0) {
      return '$$';
    }

    const existingTags = new Set(matches);

    // Check if $$ is already used
    if (existingTags.has('$$')) {
      let counter = 1;
      let tag = `$do${counter}$`;

      while (existingTags.has(tag)) {
        counter++;
        tag = `$do${counter}$`;
      }

      return tag;
    }

    return '$$';
  }

  ObjectWithArgs(node: t.ObjectWithArgs, context: DeparserContext): string {
    let result = '';

    if (node.objname && node.objname.length > 0) {
      const objContext = context.spawn('ObjectWithArgs');
      const names = ListUtils.unwrapList(node.objname).map(name => this.visit(name, objContext));
      result = names.join('.');
    }

    if (node.objfuncargs && node.objfuncargs.length > 0) {
      const funcArgs = ListUtils.unwrapList(node.objfuncargs).map(arg => this.visit(arg, context));
      result += `(${funcArgs.join(', ')})`;
    } else if (node.objargs && node.objargs.length > 0) {
      const args = ListUtils.unwrapList(node.objargs).map(arg => {
        // Handle empty objects that represent NONE in operator definitions
        if (!arg || Object.keys(arg).length === 0) {
          return 'NONE';
        }
        return this.visit(arg, context);
      });
      result += `(${args.join(', ')})`;
    } else if (node.args_unspecified) {
      // For functions with unspecified args, don't add parentheses
    } else {
      if ((context.parentNodeType === 'CommentStmt' || context.parentNodeType === 'DropStmt') &&
          context.objtype === 'OBJECT_AGGREGATE') {
        result += '(*)';
      } else if (context.parentNodeType === 'CreateOpClassItem') {
        // For operator class items, don't add empty parentheses for operators without arguments
      } else {
        result += '()';
      }
    }

    return result;
  }

  private alterOperatorOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    if (node.arg && this.getNodeType(node.arg) === 'TypeName') {
      const typeNameData = this.getNodeData(node.arg);
      if (typeNameData.names) {
        const names = ListUtils.unwrapList(typeNameData.names);
        if (names.length === 1 && names[0].String) {
          return `${quotedDefname} = ${QuoteUtils.quoteIdentifier(names[0].String.sval)}`;
        }
      }
    }

    if (node.arg && this.getNodeType(node.arg) === 'List') {
      const listData = this.getNodeData(node.arg);
      const listItems = ListUtils.unwrapList(listData.items);
      if (listItems.length === 1 && listItems[0].String) {
        const val = ['commutator', 'negator'].includes(node.defname.toLowerCase())
          ? this.deparseOperatorName(listItems, context)
          : QuoteUtils.quoteIdentifier(listItems[0].String.sval);
        return `${quotedDefname} = ${val}`;
      }
      if (listItems.length > 1 && listItems.every(item => item.String)) {
        return `${quotedDefname} = OPERATOR(${this.qualifiedOperatorName(listItems)})`;
      }
    }

    return this.defaultOption(node, argValue);
  }

  private explainOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    const optName = quotedDefname === node.defname ? quotedDefname.toUpperCase() : quotedDefname;
    if (argValue) {
      if (this.getNodeType(node.arg) === 'String') {
        const sval = this.getNodeData(node.arg).sval || '';
        const quotedVal = QuoteUtils.quoteIdentifier(sval);
        const formattedVal = quotedVal === sval ? sval.toUpperCase() : quotedVal;
        return `${optName} ${formattedVal}`;
      }
      return `${optName} ${argValue.toUpperCase()}`;
    } else {
      return optName;
    }
  }

  private databaseOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    const quotedValue = typeof argValue === 'string'
      ? QuoteUtils.escape(argValue)
      : argValue;
    return `${QuoteUtils.quoteIdentifier(node.defname)} = ${quotedValue}`;
  }

  private eventTriggerOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    // WHEN clause - use IN syntax for List arguments
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    if (node.arg && this.getNodeType(node.arg) === 'List') {
      const listData = this.getNodeData(node.arg);
      const listItems = ListUtils.unwrapList(listData.items);
      const values = listItems.map(item => {
        if (this.getNodeType(item) === 'String') {
          const stringData = this.getNodeData(item);
          return QuoteUtils.escape(stringData.sval || '');
        }
        return this.visit(item, context);
      });
      return `${quotedDefname} IN (${values.join(', ')})`;
    }
    return `${quotedDefname} = ${argValue}`;
  }

  private sequenceOption(node: t.DefElem, context: DeparserContext): string {
    if (!node.arg) {
      if (node.defname === 'minvalue' || node.defname === 'maxvalue') {
        return node.defname === 'minvalue' ? 'NO MINVALUE' : 'NO MAXVALUE';
      }
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    if (node.defname === 'owned_by') {
      // Handle List node for table.column reference
      if (node.arg && this.getNodeType(node.arg) === 'List') {
        const listData = this.getNodeData(node.arg);
        const listItems = ListUtils.unwrapList(listData.items);
        if (listItems.length === 1 && listItems[0].String?.sval === 'none') {
          return 'OWNED BY NONE';
        }
        const parts = listItems.map(item => {
          const itemData = this.getNodeData(item);
          if (this.getNodeType(item) === 'String') {
            // Check if this identifier needs quotes to preserve case
            const value = itemData.sval;
            return QuoteUtils.quoteIdentifier(value);
          }
          return this.visit(item, context);
        });
        return `OWNED BY ${parts.join('.')}`;
      } else {
        return `OWNED BY ${argValue}`;
      }
    }

    // Handle boolean sequence options
    if (node.defname === 'cycle') {
      const boolValue = String(argValue).toLowerCase();
      if (boolValue === 'true' || boolValue === '1') {
        return 'CYCLE';
      } else if (boolValue === 'false' || boolValue === '0') {
        return 'NO CYCLE';
      }
    }

    // deparser-quoting-allow -- Sequence option names are grammar keywords.
    return `${node.defname.toUpperCase()} ${argValue}`;
  }

  private defineStmtOption(node: t.DefElem, context: DeparserContext): string {
    // CREATE OPERATOR commutator/negator - must be first to prevent quoting
    if (['commutator', 'negator'].includes(node.defname.toLowerCase())) {
      if (node.arg && this.getNodeType(node.arg) === 'List') {
        const listData = this.getNodeData(node.arg);
        const listItems = ListUtils.unwrapList(listData.items);
        const preservedName = this.preserveOperatorDefElemCase(node.defname);
        if (listItems.length > 0 && listItems.every(item => item.String)) {
          return `${preservedName} = ${this.deparseOperatorName(listItems, context)}`;
        }
      }
    }

    // CREATE OPERATOR boolean flags - preserve case
    if (['hashes', 'merges'].includes(node.defname.toLowerCase()) && !node.arg) {
      if (node.defname !== node.defname.toLowerCase() && node.defname !== node.defname.toUpperCase()) {
        return QuoteUtils.quoteIdentifier(node.defname);
      }
      // deparser-quoting-allow -- Only the HASHES and MERGES grammar flags reach this branch.
      return node.defname.charAt(0).toUpperCase() + node.defname.slice(1).toLowerCase();
    }

    if (!node.arg) {
      // CREATE TYPE boolean flags - preserve quoted case for attributes like "Passedbyvalue"
      if (node.defname !== node.defname.toLowerCase() && node.defname !== node.defname.toUpperCase()) {
        return QuoteUtils.quoteIdentifier(node.defname);
      }
      return this.bareOption(node);
    }
    const argValue = this.optionArg(node, context);
    const preservedName = this.preserveOperatorDefElemCase(node.defname);

    if (['commutator', 'negator'].includes(node.defname.toLowerCase())) {
      const value = 'String' in node.arg ? QuoteUtils.formatEString(argValue) : argValue;
      return `${preservedName} = ${value}`;
    }

    // Handle boolean flags (no arguments) - preserve quoted case
    if (['hashes', 'merges'].includes(node.defname.toLowerCase())) {
      if (node.defname !== node.defname.toLowerCase() && node.defname !== node.defname.toUpperCase()) {
        return QuoteUtils.quoteIdentifier(node.defname);
      }
      return preservedName.toUpperCase();
    }

    // Handle CREATE AGGREGATE quoted identifiers - preserve quotes when needed
    const quotedDefname = QuoteUtils.quoteIdentifier(node.defname);
    if (quotedDefname !== node.defname) {
      if (node.arg) {
        if (this.getNodeType(node.arg) === 'String') {
          const stringData = this.getNodeData(node.arg);
          // Handle boolean string values without quotes
          if (stringData.sval === 'true' || stringData.sval === 'false') {
            return `${quotedDefname} = ${stringData.sval}`;
          }
          // Regular string literals get single quotes
          return `${quotedDefname} = ${QuoteUtils.escape(stringData.sval)}`;
        }
        return `${quotedDefname} = ${argValue}`;
      }
      return quotedDefname;
    }

    // Handle other operator parameters with preserved case
    if (preservedName !== node.defname) {
      if (node.arg) {
        return `${preservedName} = ${argValue}`;
      }
      return preservedName;
    }

    // CREATE TYPE context - preserve string literals with single quotes, handle boolean strings
    if (node.arg && this.getNodeType(node.arg) === 'String') {
      const stringData = this.getNodeData(node.arg);
      // Handle boolean string values without quotes
      if (stringData.sval === 'true' || stringData.sval === 'false') {
        return `${quotedDefname} = ${stringData.sval}`;
      }
      // Regular string literals get single quotes
      return `${quotedDefname} = ${QuoteUtils.escape(stringData.sval)}`;
    }
    if (node.arg && this.getNodeType(node.arg) === 'Boolean') {
      const boolData = this.getNodeData(node.arg);
      return `${quotedDefname} = ${boolData.boolval ? 'true' : 'false'}`;
    }
    if (node.arg && this.getNodeType(node.arg) === 'Integer') {
      const intData = this.getNodeData(node.arg);
      return `${quotedDefname} = ${intData.ival}`;
    }
    if (node.arg && this.getNodeType(node.arg) === 'TypeName') {
      const typeNameData = this.getNodeData(node.arg);
      if (typeNameData.names) {
        const names = ListUtils.unwrapList(typeNameData.names);
        if (names.length === 1 && names[0].String) {
          return `${quotedDefname} = ${QuoteUtils.quoteIdentifier(names[0].String.sval)}`;
        }
      }
      return `${quotedDefname} = ${argValue}`;
    }

    return this.defaultOption(node, argValue);
  }

  ScanToken(node: t.ScanToken, context: DeparserContext): string {
    return '';
  }

  private quoteDefElemArg(arg: Node | undefined, argValue: string): string {
    if (arg && this.getNodeType(arg) === 'String') {
      return QuoteUtils.escape(this.getNodeData(arg).sval || '');
    }
    return typeof argValue === 'string' && !argValue.startsWith("'")
      ? QuoteUtils.escape(argValue)
      : argValue;
  }

  private formatOptionValue(arg: Node | undefined, argValue: string): string {
    if (arg && this.getNodeType(arg) === 'String') {
      const sval: string = this.getNodeData(arg).sval || '';
      return /^[a-z_][a-z0-9_]*$/.test(sval) && keywordKindOf(sval) === 'NO_KEYWORD'
        ? sval
        : QuoteUtils.escape(sval);
    }
    return argValue;
  }

  SetToDefault(node: t.SetToDefault, context: DeparserContext): string {
    return 'DEFAULT';
  }
}
