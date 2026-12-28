import { QuoteUtils } from '@pgsql/quotes';
import { Node } from '@pgsql/types';
import * as t from '@pgsql/types';

import { keywordFor } from '../utils/keywords';
import { ListUtils } from '../utils/list-utils';
import { DeparserContext } from './base';
import { ExpressionVisitors } from './expressions';

const jsonEncodingKeywords = {
  JS_ENC_DEFAULT: '',
  JS_ENC_UTF8: 'ENCODING UTF8',
  JS_ENC_UTF16: 'ENCODING UTF16',
  JS_ENC_UTF32: 'ENCODING UTF32'
};

// SQL/JSON and XML expressions and table functions
export abstract class JsonXmlVisitors extends ExpressionVisitors {
  TableFunc(node: t.TableFunc, context: DeparserContext): string {
    const output: string[] = [];

    if (node.functype === 'TFT_XMLTABLE') {
      output.push('XMLTABLE');

      if (node.ns_names && node.ns_names.length > 0) {
        output.push('XMLNAMESPACES');
        const namespaces = ListUtils.unwrapList(node.ns_names)
          .map(ns => this.visit(ns, context))
          .join(', ');
        output.push(`(${namespaces})`);
      }

      if (node.rowexpr) {
        output.push(`(${this.visit(node.rowexpr, context)})`);
      }

      if (node.docexpr) {
        output.push('PASSING');
        output.push(this.visit(node.docexpr, context));
      }

      if (node.colexprs && node.colexprs.length > 0) {
        output.push('COLUMNS');
        const columns = ListUtils.unwrapList(node.colexprs)
          .map(col => this.visit(col, context))
          .join(', ');
        output.push(columns);
      }
    } else if (node.functype === 'TFT_JSON_TABLE') {
      output.push('JSON_TABLE');

      if (node.docexpr) {
        output.push(`(${this.visit(node.docexpr, context)})`);
      }

      if (node.rowexpr) {
        output.push(',');
        output.push(this.visit(node.rowexpr, context));
      }

      if (node.colexprs && node.colexprs.length > 0) {
        output.push('COLUMNS');
        const columns = ListUtils.unwrapList(node.colexprs)
          .map(col => this.visit(col, context))
          .join(', ');
        output.push(`(${columns})`);
      }
    }

    return output.join(' ');
  }

  RangeTableFunc(node: t.RangeTableFunc, context: DeparserContext): string {
    const output: string[] = [];

    if (node.lateral) {
      output.push('LATERAL');
    }

    const args: string[] = [];

    if (node.namespaces && node.namespaces.length > 0) {
      const namespaces = ListUtils.unwrapList(node.namespaces).map(ns => {
        const target = this.getNodeData(ns);
        const uri = this.visit(target.val, context);
        return target.name ? `${uri} AS ${QuoteUtils.quoteIdentifier(target.name)}` : `DEFAULT ${uri}`;
      });
      args.push(`XMLNAMESPACES(${namespaces.join(', ')}),`);
    }

    if (node.rowexpr) {
      args.push(this.formatXmlTableExpr(node.rowexpr, context));
    }

    if (node.docexpr) {
      args.push('PASSING');
      args.push(this.formatXmlTableExpr(node.docexpr, context));
    }

    if (node.columns && node.columns.length > 0) {
      args.push('COLUMNS');
      args.push(ListUtils.unwrapList(node.columns)
        .map(col => this.visit(col, context))
        .join(', '));
    }

    output.push(`XMLTABLE(${args.join(' ')})`);

    if (node.alias) {
      output.push(this.Alias(node.alias, context));
    }

    return output.join(' ');
  }

  private formatXmlTableExpr(expr: any, context: DeparserContext): string {
    const value = this.visit(expr, context);
    return ['A_Const', 'ColumnRef', 'ParamRef', 'FuncCall'].includes(this.getNodeType(expr))
      ? value
      : `(${value})`;
  }

  RangeTableFuncCol(node: t.RangeTableFuncCol, context: DeparserContext): string {
    const output: string[] = [];

    if (node.colname) {
      output.push(node.typeName
        ? QuoteUtils.quoteIdentifierBeforeType(node.colname)
        : QuoteUtils.quoteIdentifier(node.colname));
    }

    if (node.for_ordinality) {
      output.push('FOR ORDINALITY');
    } else if (node.typeName) {
      output.push(this.TypeName(node.typeName, context));
    }

    if (node.colexpr) {
      output.push('PATH');
      output.push(this.visit(node.colexpr, context));
    }

    if (node.coldefexpr) {
      output.push('DEFAULT');
      output.push(this.visit(node.coldefexpr, context));
    }

    if (node.is_not_null) {
      output.push('NOT NULL');
    }

    return output.join(' ');
  }

  private formatJsonFormat(format: t.JsonFormat | undefined): string | null {
    if (!format || !format.format_type || format.format_type === 'JS_FORMAT_DEFAULT') {
      return null;
    }
    const encoding = keywordFor(format.encoding || 'JS_ENC_DEFAULT', jsonEncodingKeywords, 'JSON encoding');
    return encoding ? `FORMAT JSON ${encoding}` : 'FORMAT JSON';
  }

  private formatJsonOutput(output: t.JsonOutput | undefined, context: DeparserContext): string | null {
    if (!output || !output.typeName) return null;
    const parts = ['RETURNING', this.TypeName(output.typeName, context)];
    const format = this.formatJsonFormat(output.returning?.format);
    if (format) parts.push(format);
    return parts.join(' ');
  }

  private formatJsonNullClause(absentOnNull: boolean | undefined): string {
    return absentOnNull ? 'ABSENT ON NULL' : 'NULL ON NULL';
  }

  private formatJsonUniqueClause(unique: boolean | undefined): string | null {
    return unique ? 'WITH UNIQUE KEYS' : null;
  }

  JsonValueExpr(node: t.JsonValueExpr, context: DeparserContext): string {
    const parts: string[] = [];
    if (node.raw_expr) {
      parts.push(this.visit(node.raw_expr, context));
    }
    const format = this.formatJsonFormat(node.format);
    if (format) parts.push(format);
    return parts.join(' ');
  }

  JsonKeyValue(node: t.JsonKeyValue, context: DeparserContext): string {
    const key = node.key ? this.visit(node.key, context) : '';
    const value = node.value ? this.JsonValueExpr(node.value, context) : '';
    return `${key} : ${value}`;
  }

  JsonObjectConstructor(node: t.JsonObjectConstructor, context: DeparserContext): string {
    const args: string[] = [];

    if (node.exprs && node.exprs.length > 0) {
      args.push(ListUtils.unwrapList(node.exprs).map(e => this.visit(e, context)).join(', '));
      args.push(this.formatJsonNullClause(node.absent_on_null));
      const unique = this.formatJsonUniqueClause(node.unique);
      if (unique) args.push(unique);
    }

    const output = this.formatJsonOutput(node.output, context);
    if (output) args.push(output);

    return `JSON_OBJECT(${args.join(' ')})`;
  }

  JsonArrayConstructor(node: t.JsonArrayConstructor, context: DeparserContext): string {
    const args: string[] = [];

    if (node.exprs && node.exprs.length > 0) {
      args.push(ListUtils.unwrapList(node.exprs).map(e => this.visit(e, context)).join(', '));
      args.push(this.formatJsonNullClause(node.absent_on_null));
    }

    const output = this.formatJsonOutput(node.output, context);
    if (output) args.push(output);

    return `JSON_ARRAY(${args.join(' ')})`;
  }

  JsonArrayQueryConstructor(node: t.JsonArrayQueryConstructor, context: DeparserContext): string {
    const args: string[] = [];

    if (node.query) {
      args.push(this.visit(node.query, context));
    }

    const format = this.formatJsonFormat(node.format);
    if (format) args.push(format);

    const output = this.formatJsonOutput(node.output, context);
    if (output) args.push(output);

    return `JSON_ARRAY(${args.join(' ')})`;
  }

  private formatJsonAggSuffix(ctor: t.JsonAggConstructor | undefined, context: DeparserContext): string {
    if (!ctor) return '';
    let result = '';
    if (ctor.agg_filter) {
      result += ` FILTER (WHERE ${this.visit(ctor.agg_filter, context)})`;
    }
    if (ctor.over) {
      result += this.formatOverClause(ctor.over, context);
    }
    return result;
  }

  JsonObjectAgg(node: t.JsonObjectAgg, context: DeparserContext): string {
    const args: string[] = [];

    if (node.arg) {
      args.push(this.JsonKeyValue(node.arg, context));
    }
    args.push(this.formatJsonNullClause(node.absent_on_null));
    const unique = this.formatJsonUniqueClause(node.unique);
    if (unique) args.push(unique);

    const output = this.formatJsonOutput(node.constructor?.output, context);
    if (output) args.push(output);

    return `JSON_OBJECTAGG(${args.join(' ')})${this.formatJsonAggSuffix(node.constructor, context)}`;
  }

  JsonArrayAgg(node: t.JsonArrayAgg, context: DeparserContext): string {
    const args: string[] = [];

    if (node.arg) {
      args.push(this.JsonValueExpr(node.arg, context));
    }

    const aggOrder = node.constructor?.agg_order;
    if (aggOrder && aggOrder.length > 0) {
      const orderItems = ListUtils.unwrapList(aggOrder).map(item => this.visit(item, context));
      args.push(`ORDER BY ${orderItems.join(', ')}`);
    }

    args.push(this.formatJsonNullClause(node.absent_on_null));

    const output = this.formatJsonOutput(node.constructor?.output, context);
    if (output) args.push(output);

    return `JSON_ARRAYAGG(${args.join(' ')})${this.formatJsonAggSuffix(node.constructor, context)}`;
  }

  JsonParseExpr(node: t.JsonParseExpr, context: DeparserContext): string {
    const args: string[] = [];
    if (node.expr) {
      args.push(this.JsonValueExpr(node.expr, context));
    }
    const unique = this.formatJsonUniqueClause(node.unique_keys);
    if (unique) args.push(unique);
    return `JSON(${args.join(' ')})`;
  }

  JsonScalarExpr(node: t.JsonScalarExpr, context: DeparserContext): string {
    const expr = node.expr ? this.visit(node.expr, context) : '';
    return `JSON_SCALAR(${expr})`;
  }

  JsonSerializeExpr(node: t.JsonSerializeExpr, context: DeparserContext): string {
    const args: string[] = [];
    if (node.expr) {
      args.push(this.JsonValueExpr(node.expr, context));
    }
    const output = this.formatJsonOutput(node.output, context);
    if (output) args.push(output);
    return `JSON_SERIALIZE(${args.join(' ')})`;
  }

  JsonIsPredicate(node: t.JsonIsPredicate, context: DeparserContext): string {
    const parts: string[] = [];
    if (node.expr) {
      parts.push(this.visit(node.expr, context));
    }
    const format = this.formatJsonFormat(node.format);
    if (format) parts.push(format);
    parts.push('IS JSON');
    switch (node.item_type) {
    case 'JS_TYPE_OBJECT':
      parts.push('OBJECT');
      break;
    case 'JS_TYPE_ARRAY':
      parts.push('ARRAY');
      break;
    case 'JS_TYPE_SCALAR':
      parts.push('SCALAR');
      break;
    }
    if (node.unique_keys) {
      parts.push('WITH UNIQUE KEYS');
    }
    return parts.join(' ');
  }

  JsonBehavior(node: t.JsonBehavior, context: DeparserContext): string {
    switch (node.btype) {
    case 'JSON_BEHAVIOR_NULL':
      return 'NULL';
    case 'JSON_BEHAVIOR_ERROR':
      return 'ERROR';
    case 'JSON_BEHAVIOR_EMPTY':
      return 'EMPTY';
    case 'JSON_BEHAVIOR_TRUE':
      return 'TRUE';
    case 'JSON_BEHAVIOR_FALSE':
      return 'FALSE';
    case 'JSON_BEHAVIOR_UNKNOWN':
      return 'UNKNOWN';
    case 'JSON_BEHAVIOR_EMPTY_ARRAY':
      return 'EMPTY ARRAY';
    case 'JSON_BEHAVIOR_EMPTY_OBJECT':
      return 'EMPTY OBJECT';
    case 'JSON_BEHAVIOR_DEFAULT':
      return `DEFAULT ${this.visit(node.expr as Node, context)}`;
    default:
      throw new Error(`Unsupported JsonBehavior btype: ${node.btype}`);
    }
  }

  JsonArgument(node: t.JsonArgument, context: DeparserContext): string {
    const val = node.val ? this.JsonValueExpr(node.val, context) : '';
    return `${val} AS ${QuoteUtils.quoteIdentifier(node.name)}`;
  }

  private formatJsonPassing(passing: t.Node[] | undefined, context: DeparserContext): string | null {
    if (!passing || passing.length === 0) return null;
    return 'PASSING ' + ListUtils.unwrapList(passing).map(arg => this.visit(arg, context)).join(', ');
  }

  private formatJsonWrapper(wrapper: t.JsonWrapper | undefined): string | null {
    switch (wrapper) {
    case 'JSW_NONE':
      return 'WITHOUT WRAPPER';
    case 'JSW_CONDITIONAL':
      return 'WITH CONDITIONAL WRAPPER';
    case 'JSW_UNCONDITIONAL':
      return 'WITH UNCONDITIONAL WRAPPER';
    default:
      return null;
    }
  }

  private formatJsonQuotes(quotes: t.JsonQuotes | undefined): string | null {
    switch (quotes) {
    case 'JS_QUOTES_KEEP':
      return 'KEEP QUOTES';
    case 'JS_QUOTES_OMIT':
      return 'OMIT QUOTES';
    default:
      return null;
    }
  }

  private formatJsonBehaviors(onEmpty: t.JsonBehavior | undefined, onError: t.JsonBehavior | undefined, context: DeparserContext): string[] {
    const parts: string[] = [];
    if (onEmpty) parts.push(`${this.JsonBehavior(onEmpty, context)} ON EMPTY`);
    if (onError) parts.push(`${this.JsonBehavior(onError, context)} ON ERROR`);
    return parts;
  }

  JsonFuncExpr(node: t.JsonFuncExpr, context: DeparserContext): string {
    let name: string;
    switch (node.op) {
    case 'JSON_EXISTS_OP':
      name = 'JSON_EXISTS';
      break;
    case 'JSON_QUERY_OP':
      name = 'JSON_QUERY';
      break;
    case 'JSON_VALUE_OP':
      name = 'JSON_VALUE';
      break;
    default:
      throw new Error(`Unsupported JsonFuncExpr op: ${node.op}`);
    }

    const args: string[] = [];
    const contextItem = node.context_item ? this.JsonValueExpr(node.context_item, context) : '';
    args.push(`${contextItem}, ${this.visit(node.pathspec as Node, context)}`);

    const passing = this.formatJsonPassing(node.passing, context);
    if (passing) args.push(passing);

    const output = this.formatJsonOutput(node.output, context);
    if (output) args.push(output);

    const wrapper = this.formatJsonWrapper(node.wrapper);
    if (wrapper) args.push(wrapper);

    const quotes = this.formatJsonQuotes(node.quotes);
    if (quotes) args.push(quotes);

    args.push(...this.formatJsonBehaviors(node.on_empty, node.on_error, context));

    return `${name}(${args.join(' ')})`;
  }

  JsonTablePathSpec(node: t.JsonTablePathSpec, context: DeparserContext): string {
    const path = this.visit(node.string as Node, context);
    return node.name ? `${path} AS ${QuoteUtils.quoteIdentifier(node.name)}` : path;
  }

  private formatJsonTableColumns(columns: t.Node[] | undefined, context: DeparserContext): string {
    const cols = ListUtils.unwrapList(columns || []).map(col => this.visit(col, context));
    return `COLUMNS (${cols.join(', ')})`;
  }

  // Unreserved keywords that, unquoted before the column type, read as
  // NESTED PATH, WITHOUT TIME, NULLS FIRST/LAST or FORMAT JSON instead.
  private formatJsonTableColumnName(name: string): string {
    if (['nested', 'without', 'nulls', 'format'].includes(name)) {
      return QuoteUtils.quoteIdentifierAlways(name);
    }
    return QuoteUtils.quoteIdentifier(name);
  }

  JsonTableColumn(node: t.JsonTableColumn, context: DeparserContext): string {
    if (node.coltype === 'JTC_NESTED') {
      const path = node.pathspec ? this.JsonTablePathSpec(node.pathspec, context) : '';
      return `NESTED PATH ${path} ${this.formatJsonTableColumns(node.columns, context)}`;
    }

    const parts: string[] = [this.formatJsonTableColumnName(node.name)];

    if (node.coltype === 'JTC_FOR_ORDINALITY') {
      parts.push('FOR ORDINALITY');
      return parts.join(' ');
    }

    if (node.typeName) {
      parts.push(this.TypeName(node.typeName, context));
    }

    if (node.coltype === 'JTC_EXISTS') {
      parts.push('EXISTS');
    } else if (node.coltype === 'JTC_FORMATTED') {
      parts.push(this.formatJsonFormat(node.format) || 'FORMAT JSON');
    }

    if (node.pathspec) {
      parts.push('PATH', this.JsonTablePathSpec(node.pathspec, context));
    }

    if (node.coltype !== 'JTC_EXISTS') {
      const wrapper = this.formatJsonWrapper(node.wrapper);
      if (wrapper) parts.push(wrapper);

      const quotes = this.formatJsonQuotes(node.quotes);
      if (quotes) parts.push(quotes);
    }

    parts.push(...this.formatJsonBehaviors(node.on_empty, node.on_error, context));

    return parts.join(' ');
  }

  JsonTable(node: t.JsonTable, context: DeparserContext): string {
    const output: string[] = [];

    if (node.lateral) {
      output.push('LATERAL');
    }

    const args: string[] = [];
    const contextItem = node.context_item ? this.JsonValueExpr(node.context_item, context) : '';
    const pathspec = node.pathspec ? this.JsonTablePathSpec(node.pathspec, context) : '';
    args.push(`${contextItem}, ${pathspec}`);

    const passing = this.formatJsonPassing(node.passing, context);
    if (passing) args.push(passing);

    args.push(this.formatJsonTableColumns(node.columns, context));

    if (node.on_error) {
      args.push(`${this.JsonBehavior(node.on_error, context)} ON ERROR`);
    }

    output.push(`JSON_TABLE(${args.join(' ')})`);

    if (node.alias) {
      output.push(this.Alias(node.alias, context));
    }

    return output.join(' ');
  }

  XmlExpr(node: t.XmlExpr, context: DeparserContext): string {
    // Handle XMLPI with special syntax: xmlpi(name target, content)
    if (node.op === 'IS_XMLPI') {
      if (node.name && node.args && node.args.length > 0) {
        const argStrs = ListUtils.unwrapList(node.args).map(arg => this.visit(arg, context));
        return `xmlpi(name ${QuoteUtils.quoteIdentifier(node.name)}, ${argStrs.join(', ')})`;
      } else if (node.name) {
        return `xmlpi(name ${QuoteUtils.quoteIdentifier(node.name)})`;
      } else {
        return 'XMLPI()';
      }
    }

    const output: string[] = [];

    switch (node.op) {
    case 'IS_XMLCONCAT':
      output.push('XMLCONCAT');
      break;
    case 'IS_XMLELEMENT':
      output.push('XMLELEMENT');
      const elementParts: string[] = [];
      if (node.name) {
        elementParts.push(`NAME ${QuoteUtils.quoteIdentifier(node.name)}`);
      }
      if (node.named_args && node.named_args.length > 0) {
        const namedArgStrs = ListUtils.unwrapList(node.named_args).map(arg => this.visit(arg, context));
        elementParts.push(`XMLATTRIBUTES(${namedArgStrs.join(', ')})`);
      }
      if (node.args && node.args.length > 0) {
        const argStrs = ListUtils.unwrapList(node.args).map(arg => this.visit(arg, context));
        elementParts.push(...argStrs);
      }
      if (elementParts.length > 0) {
        output.push(`(${elementParts.join(', ')})`);
      }
      break;
    case 'IS_XMLFOREST':
      output.push('XMLFOREST');
      break;
    case 'IS_XMLPARSE':
      output.push('XMLPARSE');
      const parseParts: string[] = [];
      if (node.xmloption) {
        if (node.xmloption === 'XMLOPTION_DOCUMENT') {
          parseParts.push('DOCUMENT');
        } else if (node.xmloption === 'XMLOPTION_CONTENT') {
          parseParts.push('CONTENT');
        }
      }
      if (node.args && node.args.length > 0) {
        const argStrs = ListUtils.unwrapList(node.args).map(arg => this.visit(arg, context));
        if (argStrs.length > 0) {
          parseParts.push(argStrs[0]);
        }
      }
      if (parseParts.length > 0) {
        output.push(`(${parseParts.join(' ')})`);
      }
      break;
    case 'IS_XMLROOT':
      output.push('XMLROOT');
      if (node.args && node.args.length > 0) {
        const args = ListUtils.unwrapList(node.args);
        const rootParts: string[] = [];

        if (args[0]) {
          rootParts.push(this.visit(args[0], context));
        }

        if (args[1]) {
          const versionArg = args[1];
          if (versionArg.A_Const && versionArg.A_Const.isnull) {
            rootParts.push('version NO VALUE');
          } else {
            rootParts.push(`version ${this.visit(versionArg, context)}`);
          }
        }

        if (args[2]) {
          const standaloneArg = args[2];
          if (standaloneArg.A_Const && standaloneArg.A_Const.ival !== undefined) {
            if (standaloneArg.A_Const.ival.ival === 1) {
              rootParts.push('STANDALONE NO');
            } else if (standaloneArg.A_Const.ival.ival === 2) {
              rootParts.push('STANDALONE NO VALUE');
            } else if (standaloneArg.A_Const.ival.ival === 3) {
              // STANDALONE omitted
            } else if (Object.keys(standaloneArg.A_Const.ival).length === 0) {
              rootParts.push('STANDALONE YES');
            } else {
              rootParts.push(`STANDALONE ${this.visit(standaloneArg, context)}`);
            }
          } else {
            rootParts.push(`STANDALONE ${this.visit(standaloneArg, context)}`);
          }
        }

        if (rootParts.length > 0) {
          output.push(`(${rootParts.join(', ')})`);
        }
      }
      break;
    case 'IS_XMLSERIALIZE':
      output.push('XMLSERIALIZE');
      break;
    case 'IS_DOCUMENT':
      if (node.args && node.args.length > 0) {
        const argStrs = ListUtils.unwrapList(node.args).map(arg => this.visit(arg, context));
        output.push(`${argStrs[0]} IS DOCUMENT`);
      } else {
        output.push('IS DOCUMENT');
      }
      break;
    default:
      throw new Error(`Unsupported XmlExpr op: ${node.op}`);
    }

    // Handle name and args for operations that don't have special handling
    if (node.op !== 'IS_XMLELEMENT' && node.op !== 'IS_XMLPARSE' && node.op !== 'IS_XMLROOT' && node.op !== 'IS_DOCUMENT') {
      if (node.name) {
        const quotedName = QuoteUtils.quoteIdentifier(node.name);
        output.push(`NAME ${quotedName}`);
      }

      if (node.args && node.args.length > 0) {
        const argStrs = ListUtils.unwrapList(node.args).map(arg => this.visit(arg, context));
        output.push(`(${argStrs.join(', ')})`);
      }
    }

    if (node.named_args && node.named_args.length > 0 && node.op !== 'IS_XMLELEMENT') {
      const namedArgStrs = ListUtils.unwrapList(node.named_args).map(arg => this.visit(arg, context));
      if (node.op === 'IS_XMLFOREST') {
        output.push(`(${namedArgStrs.join(', ')})`);
      } else {
        output.push(`XMLATTRIBUTES(${namedArgStrs.join(', ')})`);
      }
    }

    return output.join(' ');
  }

  XmlSerialize(node: t.XmlSerialize, context: DeparserContext): string {
    const output: string[] = ['XMLSERIALIZE'];

    output.push('(');

    if (node.typeName) {
      if (node.xmloption === 'XMLOPTION_DOCUMENT') {
        output.push('DOCUMENT');
      } else {
        output.push('CONTENT');
      }

      output.push(this.visit(node.expr as any, context));
      output.push('AS');
      output.push(this.TypeName(node.typeName, context));
      if (node.indent) {
        output.push('INDENT');
      }
    }

    output.push(')');

    return output.join(' ');
  }
}
