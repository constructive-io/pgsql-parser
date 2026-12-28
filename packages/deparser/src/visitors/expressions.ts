import { keywordKindOf, QuoteUtils } from '@pgsql/quotes';
import * as t from '@pgsql/types';

import { ListUtils } from '../utils/list-utils';
import { nameOf, namesOf } from '../utils/node-utils';
import { DeparserContext } from './base';
import { TypeVisitors } from './types';

// WindowDef.frameOptions bit flags (src/include/nodes/parsenodes.h)
const FRAMEOPTION_NONDEFAULT = 0x00001;
const FRAMEOPTION_RANGE = 0x00002;
const FRAMEOPTION_ROWS = 0x00004;
const FRAMEOPTION_GROUPS = 0x00008;
const FRAMEOPTION_BETWEEN = 0x00010;
const FRAMEOPTION_START_UNBOUNDED_PRECEDING = 0x00020;
const FRAMEOPTION_END_UNBOUNDED_PRECEDING = 0x00040;
const FRAMEOPTION_START_UNBOUNDED_FOLLOWING = 0x00080;
const FRAMEOPTION_END_UNBOUNDED_FOLLOWING = 0x00100;
const FRAMEOPTION_START_CURRENT_ROW = 0x00200;
const FRAMEOPTION_END_CURRENT_ROW = 0x00400;
const FRAMEOPTION_START_OFFSET_PRECEDING = 0x00800;
const FRAMEOPTION_END_OFFSET_PRECEDING = 0x01000;
const FRAMEOPTION_START_OFFSET_FOLLOWING = 0x02000;
const FRAMEOPTION_END_OFFSET_FOLLOWING = 0x04000;
const FRAMEOPTION_EXCLUDE_CURRENT_ROW = 0x08000;
const FRAMEOPTION_EXCLUDE_GROUP = 0x10000;
const FRAMEOPTION_EXCLUDE_TIES = 0x20000;

/**
 * List of real PostgreSQL built-in types as they appear in pg_catalog.pg_type.typname.
 * These are stored in lowercase in PostgreSQL system catalogs.
 * Use these for lookups, validations, or introspection logic.
 */

const pgCatalogTypes = [
  // Integers
  'int2',        // smallint
  'int4',        // integer
  'int8',        // bigint

  // Floating-point & numeric
  'float4',      // real
  'float8',      // double precision
  'numeric',     // arbitrary precision (aka "decimal")

  // Text & string
  'varchar',     // variable-length string
  'char',        // internal one-byte type (used in special cases)
  'bpchar',      // blank-padded char(n)
  'text',        // unlimited string
  'bool',        // boolean

  // Dates & times
  'date',        // calendar date
  'time',        // time without time zone
  'timetz',      // time with time zone
  'timestamp',   // timestamp without time zone
  'timestamptz', // timestamp with time zone
  'interval',    // duration

  // Binary & structured
  'bytea',       // binary data
  'uuid',        // universally unique identifier

  // JSON & XML
  'json',        // textual JSON
  'jsonb',       // binary JSON
  'xml',         // XML format

  // Money & bitstrings
  'money',       // currency value
  'bit',         // fixed-length bit string
  'varbit',      // variable-length bit string

  // Network types
  'inet',        // IPv4 or IPv6 address
  'cidr',        // network address
  'macaddr',     // MAC address (6 bytes)
  'macaddr8'     // MAC address (8 bytes)
];

/**
 * Parser-level type aliases accepted by PostgreSQL SQL syntax,
 * but not present in pg_catalog.pg_type. These are resolved to
 * real types during parsing and never appear in introspection.
 */
const pgCatalogTypeAliases: [string, string[]][] = [
  ['numeric', ['decimal', 'dec']],
  ['int4', ['int', 'integer']],
  ['float8', ['float']],
  ['bpchar', ['character']],
  ['varchar', ['character varying']]
];

// Expressions, operators, function calls and window clauses
export abstract class ExpressionVisitors extends TypeVisitors {
  A_Expr(node: t.A_Expr, context: DeparserContext): string {
    const kind = node.kind as string;
    const name = ListUtils.unwrapList(node.name);
    const lexpr = node.lexpr;
    const rexpr = node.rexpr;

    switch (kind) {
    case 'AEXPR_OP':
      if (lexpr && rexpr) {
        const operator = this.deparseOperatorName(name, context);
        let leftExpr = this.visit(lexpr, context);
        let rightExpr = this.visit(rexpr, context);

        // Check if left expression needs parentheses
        let leftNeedsParens = false;
        if (lexpr && 'A_Expr' in lexpr && lexpr.A_Expr?.kind === 'AEXPR_OP') {
          const leftOp = this.deparseOperatorName(ListUtils.unwrapList(lexpr.A_Expr.name), context);
          if (this.needsParentheses(leftOp, operator, 'left')) {
            leftNeedsParens = true;
          }
        }
        if (lexpr && this.isComplexExpression(lexpr)) {
          leftNeedsParens = true;
        }
        if (leftNeedsParens) {
          leftExpr = context.parens(leftExpr);
        }

        // Check if right expression needs parentheses
        let rightNeedsParens = false;
        if (rexpr && 'A_Expr' in rexpr && rexpr.A_Expr?.kind === 'AEXPR_OP') {
          const rightOp = this.deparseOperatorName(ListUtils.unwrapList(rexpr.A_Expr.name), context);
          if (this.needsParentheses(rightOp, operator, 'right')) {
            rightNeedsParens = true;
          }
        }
        if (rexpr && this.isComplexExpression(rexpr)) {
          rightNeedsParens = true;
        }
        if (rightNeedsParens) {
          rightExpr = context.parens(rightExpr);
        }

        return context.format([leftExpr, operator, rightExpr]);
      }else if (rexpr) {
        // Unary operator (e.g., unary minus: - expr)
        const operator = this.deparseOperatorName(name, context);
        let rightExpr = this.visit(rexpr, context);

        // Wrap in parentheses if rexpr is a binary A_Expr to preserve semantics
        // e.g., -(a - b) must stay -(a - b), not become -a - b
        if (rexpr && 'A_Expr' in rexpr && rexpr.A_Expr?.kind === 'AEXPR_OP' && rexpr.A_Expr?.lexpr) {
          rightExpr = context.parens(rightExpr);
        }

        return context.format([operator, rightExpr]);
      }
      break;
    case 'AEXPR_OP_ANY':
      return context.format([
        this.visit(lexpr, context),
        this.deparseOperatorName(name, context),
        'ANY',
        context.parens(this.visit(rexpr, context))
      ]);
    case 'AEXPR_OP_ALL':
      return context.format([
        this.visit(lexpr, context),
        this.deparseOperatorName(name, context),
        'ALL',
        context.parens(this.visit(rexpr, context))
      ]);
    case 'AEXPR_DISTINCT': {
      let leftExpr = this.visit(lexpr, context);
      let rightExpr = this.visit(rexpr, context);

      // Add parentheses for complex expressions
      if (lexpr && this.isComplexExpression(lexpr)) {
        leftExpr = context.parens(leftExpr);
      }
      if (rexpr && this.isComplexExpression(rexpr)) {
        rightExpr = context.parens(rightExpr);
      }

      return context.format([
        leftExpr,
        'IS DISTINCT FROM',
        rightExpr
      ]);
    }
    case 'AEXPR_NOT_DISTINCT': {
      let leftExpr = this.visit(lexpr, context);
      let rightExpr = this.visit(rexpr, context);

      // Add parentheses for complex expressions
      if (lexpr && this.isComplexExpression(lexpr)) {
        leftExpr = context.parens(leftExpr);
      }
      if (rexpr && this.isComplexExpression(rexpr)) {
        rightExpr = context.parens(rightExpr);
      }

      return context.format([
        leftExpr,
        'IS NOT DISTINCT FROM',
        rightExpr
      ]);
    }
    case 'AEXPR_NULLIF':
      return context.format([
        'NULLIF',
        context.parens([
          this.visit(lexpr, context),
          this.visit(rexpr, context)
        ].join(', '))
      ]);
    case 'AEXPR_IN':
      const inOperator = this.deparseOperatorName(name, context);
      if (inOperator === '<>' || inOperator === '!=') {
        return context.format([
          this.visit(lexpr, context),
          'NOT IN',
          context.parens(this.visit(rexpr, context))
        ]);
      } else {
        return context.format([
          this.visit(lexpr, context),
          'IN',
          context.parens(this.visit(rexpr, context))
        ]);
      }
    case 'AEXPR_LIKE':
      const likeOp = this.deparseOperatorName(name, context);
      if (likeOp === '!~~') {
        return context.format([
          this.visit(lexpr, context),
          'NOT LIKE',
          this.visit(rexpr, context)
        ]);
      } else {
        return context.format([
          this.visit(lexpr, context),
          'LIKE',
          this.visit(rexpr, context)
        ]);
      }
    case 'AEXPR_ILIKE':
      const ilikeOp = this.deparseOperatorName(name, context);
      if (ilikeOp === '!~~*') {
        return context.format([
          this.visit(lexpr, context),
          'NOT ILIKE',
          this.visit(rexpr, context)
        ]);
      } else {
        return context.format([
          this.visit(lexpr, context),
          'ILIKE',
          this.visit(rexpr, context)
        ]);
      }
    case 'AEXPR_SIMILAR':
      const similarOp = this.deparseOperatorName(name, context);
      let rightExpr: string;

      if (rexpr && 'FuncCall' in rexpr &&
            rexpr.FuncCall?.funcname?.length === 2 &&
            (rexpr.FuncCall.funcname[0] as any)?.String?.sval === 'pg_catalog' &&
            (rexpr.FuncCall.funcname[1] as any)?.String?.sval === 'similar_to_escape') {
        const args = rexpr.FuncCall.args || [];
        rightExpr = this.visit(args[0], context);
        if (args.length > 1) {
          rightExpr += ` ESCAPE ${this.visit(args[1], context)}`;
        }
      } else {
        rightExpr = this.visit(rexpr, context);
      }

      if (similarOp === '!~') {
        return context.format([
          this.visit(lexpr, context),
          'NOT SIMILAR TO',
          rightExpr
        ]);
      } else {
        return context.format([
          this.visit(lexpr, context),
          'SIMILAR TO',
          rightExpr
        ]);
      }
    case 'AEXPR_BETWEEN':
      return context.format([
        this.visit(lexpr, context),
        'BETWEEN',
        this.visitBetweenRange(rexpr, context)
      ]);
    case 'AEXPR_NOT_BETWEEN':
      return context.format([
        this.visit(lexpr, context),
        'NOT BETWEEN',
        this.visitBetweenRange(rexpr, context)
      ]);
    case 'AEXPR_BETWEEN_SYM':
      return context.format([
        this.visit(lexpr, context),
        'BETWEEN SYMMETRIC',
        this.visitBetweenRange(rexpr, context)
      ]);
    case 'AEXPR_NOT_BETWEEN_SYM':
      return context.format([
        this.visit(lexpr, context),
        'NOT BETWEEN SYMMETRIC',
        this.visitBetweenRange(rexpr, context)
      ]);
    }

    throw new Error(`Unhandled A_Expr kind: ${kind}`);
  }

  private getOperatorPrecedence(operator: string): number {
    const precedence: { [key: string]: number } = {
      '||': 1,    // string concatenation
      OR: 2,    // logical OR
      AND: 3,   // logical AND
      NOT: 4,   // logical NOT
      IS: 5,    // IS NULL, IS NOT NULL, etc.
      IN: 5,    // IN, NOT IN
      BETWEEN: 5, // BETWEEN, NOT BETWEEN
      LIKE: 5,  // LIKE, ILIKE, SIMILAR TO
      ILIKE: 5,
      SIMILAR: 5,
      '<': 6,     // comparison operators
      '<=': 6,
      '>': 6,
      '>=': 6,
      '=': 6,
      '<>': 6,
      '!=': 6,
      '+': 7,     // addition, subtraction
      '-': 7,
      '*': 8,     // multiplication, division, modulo
      '/': 8,
      '%': 8,
      '^': 9,     // exponentiation
      '~': 10,    // bitwise operators
      '&': 10,
      '|': 10,
      '#': 10,
      '<<': 10,
      '>>': 10
    };

    return precedence[operator] || 0;
  }

  private needsParentheses(childOp: string, parentOp: string, position: 'left' | 'right'): boolean {
    const childPrec = this.getOperatorPrecedence(childOp);
    const parentPrec = this.getOperatorPrecedence(parentOp);

    if (childPrec < parentPrec) {
      return true;
    }

    if (childPrec === parentPrec && position === 'right') {
      if (parentOp === '-' || parentOp === '/') {
        return true;
      }
    }

    return false;
  }

  protected isComplexExpression(node: any): boolean {
    return !!(
      node.NullTest ||
      node.BooleanTest ||
      node.BoolExpr ||
      node.CaseExpr ||
      node.CoalesceExpr ||
      node.SubLink ||
      node.A_Expr
    );
  }

  private visitBetweenRange(rexpr: any, context: DeparserContext): string {
    if (rexpr && 'List' in rexpr && rexpr.List?.items) {
      const items = rexpr.List.items.map((item: any) => this.visit(item, context));
      return items.join(' AND ');
    }
    return this.visit(rexpr, context);
  }

  BoolExpr(node: t.BoolExpr, context: DeparserContext): string {
    const boolop = node.boolop as string;
    const args = ListUtils.unwrapList(node.args);

    let formatStr = '%s';
    if (context.bool) {
      formatStr = '(%s)';
    }

    const boolContext = context.spawn('BoolExpr', { bool: true });

    // explanation of our syntax/fix below:
    // return formatStr.replace('%s', andArgs); // ❌ Interprets $ as special syntax
    // return formatStr.replace('%s', () => andArgs); // ✅ Function callback prevents interpretation

    switch (boolop) {
    case 'AND_EXPR':
      if (context.isPretty() && args.length > 1) {
        const andArgs = args.map(arg => this.visit(arg, boolContext)).join(context.newline() + context.indent('AND '));
        return formatStr.replace('%s', () => andArgs);
      } else {
        const andArgs = args.map(arg => this.visit(arg, boolContext)).join(' AND ');
        return formatStr.replace('%s', () => andArgs);
      }
    case 'OR_EXPR':
      if (context.isPretty() && args.length > 1) {
        const orArgs = args.map(arg => this.visit(arg, boolContext)).join(context.newline() + context.indent('OR '));
        return formatStr.replace('%s', () => orArgs);
      } else {
        const orArgs = args.map(arg => this.visit(arg, boolContext)).join(' OR ');
        return formatStr.replace('%s', () => orArgs);
      }
    case 'NOT_EXPR':
      return `NOT (${this.visit(args[0], context)})`;
    default:
      throw new Error(`Unhandled BoolExpr boolop: ${boolop}`);
    }
  }

  FuncCall(node: t.FuncCall, context: DeparserContext): string {
    const funcname = ListUtils.unwrapList(node.funcname);
    const args = ListUtils.unwrapList(node.args);
    const name = QuoteUtils.quoteDottedName(namesOf(funcname));

    // Handle special SQL syntax functions like XMLEXISTS and EXTRACT
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.xmlexists' && args.length >= 2) {
      const xpath = this.visit(args[0], context);
      const xmlDoc = this.visit(args[1], context);
      return `xmlexists (${xpath} PASSING ${xmlDoc})`;
    }

    // Handle EXTRACT function with SQL syntax
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.extract' && args.length >= 2) {
      let field = this.visit(args[0], context);
      const source = this.visit(args[1], context);
      // EXTRACT requires an unquoted uppercase keyword (EPOCH, YEAR, etc.)
      // but A_Const sval deparsing wraps it in single quotes — strip and uppercase
      // only when it is spelled the way the bare-keyword form parses back
      if (/^'(?:year|month|day|hour|minute|second)'$/.test(field)
        || (/^'[a-z_][a-z0-9_]*'$/.test(field) && keywordKindOf(field.slice(1, -1)) === 'NO_KEYWORD')) {
        field = field.slice(1, -1).toUpperCase();
      }
      return `EXTRACT(${field} FROM ${source})`;
    }

    // Handle TRIM function with SQL syntax (TRIM TRAILING/LEADING/BOTH)
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && (name === 'pg_catalog.rtrim' || name === 'pg_catalog.ltrim' || name === 'pg_catalog.btrim') && args.length >= 1) {
      const source = this.visit(args[0], context);
      let trimChar = '';

      // Handle optional trim character (second argument)
      if (args.length >= 2) {
        trimChar = ` ${this.visit(args[1], context)}`;
      }

      if (name === 'pg_catalog.rtrim') {
        return `TRIM(TRAILING${trimChar} FROM ${source})`;
      } else if (name === 'pg_catalog.ltrim') {
        return `TRIM(LEADING${trimChar} FROM ${source})`;
      } else if (name === 'pg_catalog.btrim') {
        return `TRIM(BOTH${trimChar} FROM ${source})`;
      }
    }

    // Handle COLLATION FOR function - use SQL syntax instead of function call
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.pg_collation_for') {
      const argStrs = args.map(arg => this.visit(arg, context));
      return `COLLATION FOR (${argStrs.join(', ')})`;
    }

    // Handle SUBSTRING function with FROM ... FOR ... syntax
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.substring') {
      const source = this.visit(args[0], context);
      if (args.length === 3) {
        const start = this.visit(args[1], context);
        const length = this.visit(args[2], context);
        return `SUBSTRING(${source} FROM ${start} FOR ${length})`;
      } else if (args.length === 2) {
        const start = this.visit(args[1], context);
        return `SUBSTRING(${source} FROM ${start})`;
      }
    }

    // Handle POSITION function with IN syntax
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.position') {
      if (args.length === 2) {
        const string = this.visit(args[0], context);
        const substring = this.visit(args[1], context);
        return `POSITION(${substring} IN ${string})`;
      }
    }

    // Handle OVERLAY function with PLACING ... FROM ... FOR ... syntax
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.overlay') {
      if (args.length === 4) {
        const string = this.visit(args[0], context);
        const substring = this.visit(args[1], context);
        const start = this.visit(args[2], context);
        const length = this.visit(args[3], context);
        return `OVERLAY(${string} PLACING ${substring} FROM ${start} FOR ${length})`;
      } else if (args.length === 3) {
        const string = this.visit(args[0], context);
        const substring = this.visit(args[1], context);
        const start = this.visit(args[2], context);
        return `OVERLAY(${string} PLACING ${substring} FROM ${start})`;
      }
    }

    // Handle IS NORMALIZED function with SQL syntax
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.is_normalized') {
      const string = this.visit(args[0], context);
      if (args.length === 2) {
        const form = this.visit(args[1], context);
        const formValue = form.replace(/'/g, '');
        return `${string} IS ${formValue} NORMALIZED`;
      } else {
        return `${string} IS NORMALIZED`;
      }
    }

    // Handle NORMALIZE function with SQL syntax
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.normalize') {
      const string = this.visit(args[0], context);
      if (args.length === 2) {
        const form = this.visit(args[1], context);
        const formValue = form.replace(/'/g, '');
        return `normalize(${string}, ${formValue})`;
      } else {
        return `normalize(${string})`;
      }
    }

    // Handle SYSTEM_USER function with SQL syntax (no parentheses)
    if (node.funcformat === 'COERCE_SQL_SYNTAX' && name === 'pg_catalog.system_user' && args.length === 0) {
      return 'SYSTEM_USER';
    }

    // Handle OVERLAPS operator with special infix syntax
    if (name === 'pg_catalog.overlaps' && args.length === 4) {
      const left1 = this.visit(args[0], context);
      const left2 = this.visit(args[1], context);
      const right1 = this.visit(args[2], context);
      const right2 = this.visit(args[3], context);
      return `(${left1}, ${left2}) OVERLAPS (${right1}, ${right2})`;
    }

    // Handle AT TIME ZONE operator with special infix syntax
    if (name === 'pg_catalog.timezone' && args.length === 2) {
      let timestamp = this.visit(args[1], context);
      const timezone = this.visit(args[0], context);

      // Add parentheses around timestamp if it contains arithmetic operations
      if (args[1] && 'A_Expr' in args[1] && args[1].A_Expr?.kind === 'AEXPR_OP') {
        const op = this.deparseOperatorName(ListUtils.unwrapList(args[1].A_Expr.name), context);
        if (op === '+' || op === '-' || op === '*' || op === '/') {
          timestamp = context.parens(timestamp);
        }
      }

      return `${timestamp} AT TIME ZONE ${timezone}`;
    }

    const params: string[] = [];

    if (node.agg_star) {
      if (node.agg_distinct) {
        params.push('DISTINCT *');
      } else {
        params.push('*');
      }
    } else {
      const argStrs = args.map(arg => this.visit(arg, context));
      if (node.func_variadic && argStrs.length > 0) {
        const lastIndex = argStrs.length - 1;
        argStrs[lastIndex] = `VARIADIC ${argStrs[lastIndex]}`;
      }

      if (node.agg_distinct && argStrs.length > 0) {
        params.push('DISTINCT ' + argStrs.join(', '));
      } else {
        params.push(...argStrs);
      }
    }

    // Handle aggregate ORDER BY clause - it should be part of the function call without comma separation
    let orderByClause = '';
    if (node.agg_order && node.agg_order.length > 0) {
      const orderItems = ListUtils.unwrapList(node.agg_order);
      const orderStrs = orderItems.map(item => this.visit(item, context));
      if (node.agg_within_group) {
        // For WITHIN GROUP aggregates, ORDER BY goes outside the parentheses
        orderByClause = ` WITHIN GROUP (ORDER BY ${orderStrs.join(', ')})`;
      } else {
        // For regular aggregates, ORDER BY goes inside the parentheses
        orderByClause = ` ORDER BY ${orderStrs.join(', ')}`;
      }
    }

    let result;
    if (node.agg_within_group && orderByClause) {
      result = `${name}(${params.join(', ')})${orderByClause}`;
    } else {
      // For regular functions, ORDER BY goes inside the parentheses
      result = `${name}(${params.join(', ')}${orderByClause})`;
    }

    if (node.agg_filter) {
      result += ` FILTER (WHERE ${this.visit(node.agg_filter, context)})`;
    }

    if (node.over) {
      result += this.formatOverClause(node.over, context);
    }

    return result;
  }

  protected formatOverClause(over: t.WindowDef, context: DeparserContext): string {
    if (over.name) {
      return ` OVER ${QuoteUtils.quoteIdentifier(over.name)}`;
    }

    const windowParts: string[] = [];

    if (over.refname) {
      windowParts.push(QuoteUtils.quoteIdentifier(over.refname));
    }

    if (over.partitionClause) {
      const partitions = ListUtils.unwrapList(over.partitionClause);
      const partitionStrs = partitions.map(p => this.visit(p, context));
      windowParts.push(`PARTITION BY ${partitionStrs.join(', ')}`);
    }

    if (over.orderClause) {
      const orders = ListUtils.unwrapList(over.orderClause);
      const orderStrs = orders.map(o => this.visit(o, context));
      windowParts.push(`ORDER BY ${orderStrs.join(', ')}`);
    }

    const frameClause = this.formatWindowFrame(over, context.spawn('FuncCall'));
    if (frameClause) {
      windowParts.push(frameClause);
    }

    if (windowParts.length === 0) {
      return ' OVER ()';
    }
    if (context.isPretty() && windowParts.length > 1) {
      const formattedParts = windowParts.map(part => context.indent(part));
      return ` OVER (${context.newline()}${formattedParts.join(context.newline())}${context.newline()})`;
    }
    return ` OVER (${windowParts.join(' ')})`;
  }

  FuncExpr(node: t.FuncExpr, context: DeparserContext): string {
    const funcName = `func_${node.funcid}`;
    const args = node.args ? ListUtils.unwrapList(node.args).map(arg => this.visit(arg, context)).join(', ') : '';
    return `${funcName}(${args})`;
  }

  private isPgCatalogType(typeName: string): boolean {
    const cleanTypeName = typeName.replace(/^pg_catalog\./, '');

    if (pgCatalogTypes.includes(cleanTypeName)) {
      return true;
    }

    for (const [realType, aliases] of pgCatalogTypeAliases) {
      if (aliases.includes(cleanTypeName)) {
        return true;
      }
    }

    return false;
  }

  A_ArrayExpr(node: t.A_ArrayExpr, context: DeparserContext): string {
    const elements = ListUtils.unwrapList(node.elements);
    const elementStrs = elements.map(el => this.visit(el, context));
    return `ARRAY[${elementStrs.join(', ')}]`;
  }

  A_Indices(node: t.A_Indices, context: DeparserContext): string {
    const output: string[] = [];

    if (node.is_slice) {
      if (node.lidx) {
        output.push(this.visit(node.lidx, context));
      }
      output.push(':');
      if (node.uidx) {
        output.push(this.visit(node.uidx, context));
      }
    } else {
      if (node.uidx) {
        output.push(this.visit(node.uidx, context));
      }
    }

    return `[${output.join('')}]`;
  }

  A_Indirection(node: t.A_Indirection, context: DeparserContext): string {
    let argStr = this.visit(node.arg, context);

    const argType = this.getNodeType(node.arg);
    // Grammar: only a parameter takes indirection bare; every other target is
    // `'(' a_expr ')' opt_indirection` (a plain column subscript is the same node).
    if (argType !== 'ParamRef') {
      argStr = `(${argStr})`;
    }

    const output = [argStr];
    const indirection = ListUtils.unwrapList(node.indirection);

    for (const subnode of indirection) {
      if (subnode.String || subnode.A_Star) {
        const value = subnode.A_Star ? '*' : QuoteUtils.quoteIdentifier(nameOf(subnode));
        output.push(`.${value}`);
      } else {
        output.push(this.visit(subnode, context));
      }
    }

    return output.join('');
  }

  CaseExpr(node: t.CaseExpr, context: DeparserContext): string {
    const output: string[] = ['CASE'];

    if (node.arg) {
      output.push(this.visit(node.arg, context));
    }

    const args = ListUtils.unwrapList(node.args);

    if (context.isPretty() && args.length > 0) {
      for (const arg of args) {
        const whenClause = this.visit(arg, context);
        output.push(context.newline() + context.indent(whenClause));
      }

      if (node.defresult) {
        const elseResult = this.visit(node.defresult, context);
        output.push(context.newline() + context.indent('ELSE ' + elseResult));
      }

      output.push(context.newline() + 'END');
      return output.join(' ');
    } else {
      for (const arg of args) {
        output.push(this.visit(arg, context));
      }

      if (node.defresult) {
        output.push('ELSE');
        output.push(this.visit(node.defresult, context));
      }

      output.push('END');
      return output.join(' ');
    }
  }

  CoalesceExpr(node: t.CoalesceExpr, context: DeparserContext): string {
    const args = ListUtils.unwrapList(node.args);
    const argStrs = args.map(arg => this.visit(arg, context));
    return `COALESCE(${argStrs.join(', ')})`;
  }

  private isNegativeConstant(node: t.A_Const): boolean {
    const constant = node as any;
    const integer = constant.ival?.ival ?? constant.ival ?? constant.val?.Integer?.ival ??
      constant.Integer?.ival ?? constant.Integer;
    const numeric = constant.fval?.fval ?? constant.fval ?? constant.val?.Float?.fval ??
      constant.Float?.fval ?? constant.Float;
    // PG stores floats and oversized integers as lexemes, including the sign of -0.0.
    return String(integer ?? numeric ?? '').startsWith('-');
  }

  TypeCast(node: t.TypeCast, context: DeparserContext): string {
    const arg = this.visit(node.arg, context);
    const typeName = this.TypeName(node.typeName, context);

    const names = node.typeName?.names;
    if (names?.length === 2 &&
        'String' in names[0] && names[0].String.sval === 'pg_catalog' &&
        'String' in names[1] && names[1].String.sval === 'bpchar') {
      return `CAST(${arg} AS ${typeName})`;
    }

    if (this.isPgCatalogType(typeName)) {
      const cleanTypeName = typeName.replace(/^pg_catalog\./, '');
      if ('FuncCall' in node.arg) {
        return `${context.parens(arg)}::${cleanTypeName}`;
      }
      // A bare minus binds outside a postfix cast, not inside its argument.
      if ('ColumnRef' in node.arg || ('A_Const' in node.arg && !this.isNegativeConstant(node.arg.A_Const))) {
        return `${arg}::${cleanTypeName}`;
      }
    }

    return `CAST(${arg} AS ${typeName})`;
  }

  CollateClause(node: t.CollateClause, context: DeparserContext): string {
    const output: string[] = [];

    if (node.arg) {
      let argStr = this.visit(node.arg, context);

      const argType = this.getNodeType(node.arg);
      if (argType === 'A_Expr' || argType === 'FuncCall' || argType === 'SubLink') {
        argStr = `(${argStr})`;
      }

      output.push(argStr);
    }

    output.push('COLLATE');

    if (node.collname) {
      const collname = ListUtils.unwrapList(node.collname);
      output.push(collname.map(n => this.visit(n, context)).join('.'));
    }

    return output.join(' ');
  }

  BooleanTest(node: t.BooleanTest, context: DeparserContext): string {
    const output: string[] = [];
    const boolContext = context.spawn('BooleanTest', { bool: true });

    output.push(this.visit(node.arg, boolContext));

    switch (node.booltesttype as string) {
    case 'IS_TRUE':
      output.push('IS TRUE');
      break;
    case 'IS_NOT_TRUE':
      output.push('IS NOT TRUE');
      break;
    case 'IS_FALSE':
      output.push('IS FALSE');
      break;
    case 'IS_NOT_FALSE':
      output.push('IS NOT FALSE');
      break;
    case 'IS_UNKNOWN':
      output.push('IS UNKNOWN');
      break;
    case 'IS_NOT_UNKNOWN':
      output.push('IS NOT UNKNOWN');
      break;
    }

    return output.join(' ');
  }

  NullTest(node: t.NullTest, context: DeparserContext): string {
    const output: string[] = [];

    output.push(this.visit(node.arg, context));

    switch (node.nulltesttype as string) {
    case 'IS_NULL':
      output.push('IS NULL');
      break;
    case 'IS_NOT_NULL':
      output.push('IS NOT NULL');
      break;
    }

    return output.join(' ');
  }

  SubLink(node: t.SubLink, context: DeparserContext): string {
    const subselect = context.parens(this.visit(node.subselect, context));

    switch (node.subLinkType) {
    case 'ANY_SUBLINK':
      if (node.testexpr && node.operName) {
        const testExpr = this.visit(node.testexpr, context);
        const operator = this.deparseOperatorName(node.operName, context);
        return `${testExpr} ${operator} ANY ${subselect}`;
      } else if (node.testexpr) {
        const testExpr = this.visit(node.testexpr, context);
        return `${testExpr} IN ${subselect}`;
      }
      return subselect;
    case 'ALL_SUBLINK':
      if (node.testexpr && node.operName) {
        const testExpr = this.visit(node.testexpr, context);
        const operator = this.deparseOperatorName(node.operName, context);
        return `${testExpr} ${operator} ALL ${subselect}`;
      }
      return subselect;
    case 'EXISTS_SUBLINK':
      return `EXISTS ${subselect}`;
    case 'ARRAY_SUBLINK':
      return `ARRAY${subselect}`;
    case 'EXPR_SUBLINK':
    default:
      return subselect;
    }
  }

  CaseWhen(node: t.CaseWhen, context: DeparserContext): string {
    const output: string[] = ['WHEN'];

    if (node.expr) {
      output.push(this.visit(node.expr, context));
    }

    output.push('THEN');

    if (node.result) {
      output.push(this.visit(node.result, context));
    }

    return output.join(' ');
  }

  protected formatWindowFrame(node: any, context: DeparserContext): string | null {
    if (!node.frameOptions || !(node.frameOptions & FRAMEOPTION_NONDEFAULT)) return null;

    const frameOptions: number = node.frameOptions;
    const frameParts: string[] = [];

    if (frameOptions & FRAMEOPTION_RANGE) {
      frameParts.push('RANGE');
    } else if (frameOptions & FRAMEOPTION_ROWS) {
      frameParts.push('ROWS');
    } else if (frameOptions & FRAMEOPTION_GROUPS) {
      frameParts.push('GROUPS');
    }

    if (frameParts.length === 0) return null;

    let start: string | null = null;
    if (frameOptions & FRAMEOPTION_START_UNBOUNDED_PRECEDING) {
      start = 'UNBOUNDED PRECEDING';
    } else if (frameOptions & FRAMEOPTION_START_UNBOUNDED_FOLLOWING) {
      start = 'UNBOUNDED FOLLOWING';
    } else if (frameOptions & FRAMEOPTION_START_CURRENT_ROW) {
      start = 'CURRENT ROW';
    } else if (frameOptions & FRAMEOPTION_START_OFFSET_PRECEDING && node.startOffset) {
      start = `${this.visit(node.startOffset, context)} PRECEDING`;
    } else if (frameOptions & FRAMEOPTION_START_OFFSET_FOLLOWING && node.startOffset) {
      start = `${this.visit(node.startOffset, context)} FOLLOWING`;
    }

    let end: string | null = null;
    if (frameOptions & FRAMEOPTION_END_UNBOUNDED_PRECEDING) {
      end = 'UNBOUNDED PRECEDING';
    } else if (frameOptions & FRAMEOPTION_END_UNBOUNDED_FOLLOWING) {
      end = 'UNBOUNDED FOLLOWING';
    } else if (frameOptions & FRAMEOPTION_END_CURRENT_ROW) {
      end = 'CURRENT ROW';
    } else if (frameOptions & FRAMEOPTION_END_OFFSET_PRECEDING && node.endOffset) {
      end = `${this.visit(node.endOffset, context)} PRECEDING`;
    } else if (frameOptions & FRAMEOPTION_END_OFFSET_FOLLOWING && node.endOffset) {
      end = `${this.visit(node.endOffset, context)} FOLLOWING`;
    }

    if (start) {
      if (frameOptions & FRAMEOPTION_BETWEEN) {
        frameParts.push(`BETWEEN ${start} AND ${end ?? 'CURRENT ROW'}`);
      } else {
        frameParts.push(start);
      }
    }

    if (frameOptions & FRAMEOPTION_EXCLUDE_CURRENT_ROW) {
      frameParts.push('EXCLUDE CURRENT ROW');
    } else if (frameOptions & FRAMEOPTION_EXCLUDE_GROUP) {
      frameParts.push('EXCLUDE GROUP');
    } else if (frameOptions & FRAMEOPTION_EXCLUDE_TIES) {
      frameParts.push('EXCLUDE TIES');
    }

    return frameParts.join(' ');
  }

  MinMaxExpr(node: t.MinMaxExpr, context: DeparserContext): string {
    const args = ListUtils.unwrapList(node.args);
    const argStrs = args.map(arg => this.visit(arg, context));

    if (node.op === 'IS_GREATEST') {
      return `GREATEST(${argStrs.join(', ')})`;
    } else {
      return `LEAST(${argStrs.join(', ')})`;
    }
  }

  RowExpr(node: t.RowExpr, context: DeparserContext): string {
    const args = ListUtils.unwrapList(node.args);
    const argStrs = args.map(arg => this.visit(arg, context));

    if (node.row_format === 'COERCE_IMPLICIT_CAST') {
      return `(${argStrs.join(', ')})`;
    }

    return `ROW(${argStrs.join(', ')})`;
  }

  OpExpr(node: t.OpExpr, context: DeparserContext): string {
    const args = ListUtils.unwrapList(node.args);
    if (args.length === 2) {
      const left = this.visit(args[0], context);
      const right = this.visit(args[1], context);
      const opname = this.getOperatorName(node.opno);
      return `${left} ${opname} ${right}`;
    } else if (args.length === 1) {
      const arg = this.visit(args[0], context);
      const opname = this.getOperatorName(node.opno);
      return `${opname} ${arg}`;
    }
    throw new Error(`Unsupported OpExpr with ${args.length} arguments`);
  }

  DistinctExpr(node: t.DistinctExpr, context: DeparserContext): string {
    const args = ListUtils.unwrapList(node.args);
    if (args.length === 2) {
      const literalContext = context.spawn('DistinctExpr', { isStringLiteral: true });
      const left = this.visit(args[0], literalContext);
      const right = this.visit(args[1], literalContext);
      return `${left} IS DISTINCT FROM ${right}`;
    }
    throw new Error(`DistinctExpr requires exactly 2 arguments, got ${args.length}`);
  }

  NullIfExpr(node: t.NullIfExpr, context: DeparserContext): string {
    const args = ListUtils.unwrapList(node.args);
    if (args.length === 2) {
      const literalContext = context.spawn('NullIfExpr', { isStringLiteral: true });
      const left = this.visit(args[0], literalContext);
      const right = this.visit(args[1], literalContext);
      return `NULLIF(${left}, ${right})`;
    }
    throw new Error(`NullIfExpr requires exactly 2 arguments, got ${args.length}`);
  }

  ScalarArrayOpExpr(node: t.ScalarArrayOpExpr, context: DeparserContext): string {
    const args = ListUtils.unwrapList(node.args);
    if (args.length === 2) {
      const left = this.visit(args[0], context);
      const right = this.visit(args[1], context);
      const operator = node.useOr ? 'ANY' : 'ALL';
      const opname = this.getOperatorName(node.opno);
      return `${left} ${opname} ${operator}(${right})`;
    }
    throw new Error(`ScalarArrayOpExpr requires exactly 2 arguments, got ${args.length}`);
  }

  Aggref(node: t.Aggref, context: DeparserContext): string {
    const funcName = this.getAggFunctionName(node.aggfnoid);
    let result = funcName + '(';

    const hasDistinct = node.aggdistinct && node.aggdistinct.length > 0;

    if (node.args && node.args.length > 0) {
      const args = ListUtils.unwrapList(node.args);
      const argStrs = args.map(arg => this.visit(arg, context));

      if (hasDistinct) {
        result += 'DISTINCT ' + argStrs.join(', ');
      } else {
        result += argStrs.join(', ');
      }
    } else if (funcName.toUpperCase() === 'COUNT') {
      if (hasDistinct) {
        result += 'DISTINCT *';
      } else {
        result += '*';
      }
    }

    result += ')';

    if (node.aggorder && node.aggorder.length > 0) {
      result += ' ORDER BY ';
      const orderItems = ListUtils.unwrapList(node.aggorder);
      const orderStrs = orderItems.map(item => this.visit(item, context));
      result += orderStrs.join(', ');
    }

    return result;
  }

  WindowFunc(node: t.WindowFunc, context: DeparserContext): string {
    const funcName = this.getWindowFunctionName(node.winfnoid);
    let result = funcName + '(';

    if (node.args && node.args.length > 0) {
      const args = ListUtils.unwrapList(node.args);
      const argStrs = args.map(arg => this.visit(arg, context));
      result += argStrs.join(', ');
    }

    result += ') OVER (';

    if (node.winref && typeof node.winref === 'object') {
      result += this.visit(node.winref as any, context);
    } else if (node.winref) {
      result += 'ORDER BY created_at ASC';
    }

    result += ')';

    return result;
  }

  FieldSelect(node: t.FieldSelect, context: DeparserContext): string {
    const output: string[] = [];

    if (node.arg) {
      output.push(this.visit(node.arg, context));
    }

    if (node.fieldnum !== undefined) {
      output.push(`.field_${node.fieldnum}`);
    }

    return output.join('');
  }

  RelabelType(node: t.RelabelType, context: DeparserContext): string {
    if (node.arg) {
      const literalContext = context.spawn('RelabelType', { isStringLiteral: true });
      return this.visit(node.arg, literalContext);
    }
    return '';
  }

  CoerceViaIO(node: t.CoerceViaIO, context: DeparserContext): string {
    if (node.arg) {
      return this.visit(node.arg, context);
    }
    return '';
  }

  ArrayCoerceExpr(node: t.ArrayCoerceExpr, context: DeparserContext): string {
    if (node.arg) {
      return this.visit(node.arg, context);
    }
    return '';
  }

  ConvertRowtypeExpr(node: t.ConvertRowtypeExpr, context: DeparserContext): string {
    if (node.arg) {
      const literalContext = context.spawn('ConvertRowtypeExpr', { isStringLiteral: true });
      return this.visit(node.arg, literalContext);
    }
    return '';
  }

  NamedArgExpr(node: t.NamedArgExpr, context: DeparserContext): string {
    const output: string[] = [];

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
      output.push('=>');
    }

    if (node.arg) {
      output.push(this.visit(node.arg, context));
    }

    return output.join(' ');
  }

  private getAggFunctionName(aggfnoid?: number): string {
    const commonAggFunctions: { [key: number]: string } = {
      2100: 'avg',
      2101: 'count',
      2102: 'max',
      2103: 'min',
      2104: 'sum',
      2105: 'stddev',
      2106: 'variance',
      2107: 'array_agg',
      2108: 'string_agg'
    };

    return commonAggFunctions[aggfnoid || 0] || 'unknown_agg';
  }

  private getWindowFunctionName(winfnoid?: number): string {
    const commonWindowFunctions: { [key: number]: string } = {
      3100: 'row_number',
      3101: 'rank',
      3102: 'dense_rank',
      3103: 'percent_rank',
      3104: 'cume_dist',
      3105: 'ntile',
      3106: 'lag',
      3107: 'lead',
      3108: 'first_value',
      3109: 'last_value'
    };

    return commonWindowFunctions[winfnoid || 0] || 'unknown_window_func';
  }

  private getOperatorName(opno?: number): string {
    const commonOperators: { [key: number]: string } = {
      96: '=',
      518: '<>',
      97: '<',
      521: '>',
      523: '<=',
      525: '>=',
      551: '+',
      552: '-',
      553: '*',
      554: '/',
      555: '%',
      484: '-', // unary minus
      1752: '~~', // LIKE
      1753: '!~~', // NOT LIKE
      1754: '~~*', // ILIKE
      1755: '!~~*', // NOT ILIKE
      15: '=', // int4eq
      58: '<', // int4lt
      59: '<=', // int4le
      61: '>', // int4gt
      62: '>=', // int4ge
    };

    return commonOperators[opno || 0] || '=';
  }

  Var(node: t.Var, context: DeparserContext): string {
    if (node.varno && node.varattno) {
      return `$${node.varno}.${node.varattno}`;
    }
    return '$var';
  }

  SQLValueFunction(node: t.SQLValueFunction, context: DeparserContext): string {
    switch (node.op) {
    case 'SVFOP_CURRENT_DATE':
      return 'CURRENT_DATE';
    case 'SVFOP_CURRENT_TIME':
      return 'CURRENT_TIME';
    case 'SVFOP_CURRENT_TIME_N':
      return `CURRENT_TIME(${node.typmod || 0})`;
    case 'SVFOP_CURRENT_TIMESTAMP':
      return 'CURRENT_TIMESTAMP';
    case 'SVFOP_CURRENT_TIMESTAMP_N':
      return `CURRENT_TIMESTAMP(${node.typmod || 0})`;
    case 'SVFOP_LOCALTIME':
      return 'LOCALTIME';
    case 'SVFOP_LOCALTIME_N':
      return `LOCALTIME(${node.typmod || 0})`;
    case 'SVFOP_LOCALTIMESTAMP':
      return 'LOCALTIMESTAMP';
    case 'SVFOP_LOCALTIMESTAMP_N':
      return `LOCALTIMESTAMP(${node.typmod || 0})`;
    case 'SVFOP_CURRENT_ROLE':
      return 'CURRENT_ROLE';
    case 'SVFOP_CURRENT_USER':
      return 'CURRENT_USER';
    case 'SVFOP_USER':
      return 'USER';
    case 'SVFOP_SESSION_USER':
      return 'SESSION_USER';
    case 'SVFOP_CURRENT_CATALOG':
      return 'CURRENT_CATALOG';
    case 'SVFOP_CURRENT_SCHEMA':
      return 'CURRENT_SCHEMA';
    default:
      throw new Error(`Unsupported SQLValueFunction op: ${node.op}`);
    }
  }

  GroupingFunc(node: t.GroupingFunc, context: DeparserContext): string {
    const output: string[] = ['GROUPING'];

    if (node.args && node.args.length > 0) {
      const argStrs = ListUtils.unwrapList(node.args).map(arg => this.visit(arg, context));
      output.push(`(${argStrs.join(', ')})`);
    } else {
      output.push('()');
    }

    return output.join('');
  }
}
