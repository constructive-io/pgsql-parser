import { QuoteUtils } from '@pgsql/quotes';
import { Node } from '@pgsql/types';
import * as t from '@pgsql/types';

import { keywordFor, persistenceKeyword } from '../utils/keywords';
import { ListUtils } from '../utils/list-utils';
import { nameOf } from '../utils/node-utils';
import { DeparserContext } from './base';
import { JsonXmlVisitors } from './json-xml';

const cteMaterializeKeywords = {
  CTEMaterializeDefault: '',
  CTEMaterializeAlways: 'MATERIALIZED',
  CTEMaterializeNever: 'NOT MATERIALIZED'
};

const lockWaitKeywords = { LockWaitBlock: '', LockWaitSkip: 'SKIP LOCKED', LockWaitError: 'NOWAIT' };

// SELECT, INSERT, UPDATE, DELETE, MERGE and their clauses
export abstract class QueryVisitors extends JsonXmlVisitors {
  SelectStmt(node: t.SelectStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.withClause) {
      output.push(this.WithClause(node.withClause, context));
    }

    if (!node.op || node.op === 'SETOP_NONE') {
      if (node.valuesLists == null) {
        if (!context.isPretty() || !node.targetList) {
          output.push('SELECT');
        }
      }
    }else {
      const leftStmt = this.SelectStmt(node.larg as t.SelectStmt, context);
      const rightStmt = this.SelectStmt(node.rarg as t.SelectStmt, context);

      // Add parentheses if the operand is a set operation OR has ORDER BY/LIMIT clauses OR has WITH clause
      const leftNeedsParens = node.larg && (
        ((node.larg as t.SelectStmt).op && (node.larg as t.SelectStmt).op !== 'SETOP_NONE') ||
        (node.larg as t.SelectStmt).sortClause ||
        (node.larg as t.SelectStmt).limitCount ||
        (node.larg as t.SelectStmt).limitOffset ||
        (node.larg as t.SelectStmt).withClause
      );
      const rightNeedsParens = node.rarg && (
        ((node.rarg as t.SelectStmt).op && (node.rarg as t.SelectStmt).op !== 'SETOP_NONE') ||
        (node.rarg as t.SelectStmt).sortClause ||
        (node.rarg as t.SelectStmt).limitCount ||
        (node.rarg as t.SelectStmt).limitOffset ||
        (node.rarg as t.SelectStmt).withClause
      );

      if (leftNeedsParens) {
        output.push(context.parens(leftStmt));
      } else {
        output.push(leftStmt);
      }

      switch (node.op) {
      case 'SETOP_UNION':
        output.push('UNION');
        break;
      case 'SETOP_INTERSECT':
        output.push('INTERSECT');
        break;
      case 'SETOP_EXCEPT':
        output.push('EXCEPT');
        break;
      default:
        throw new Error(`Bad SelectStmt op: ${node.op}`);
      }

      if (node.all) {
        output.push('ALL');
      }

      if (rightNeedsParens) {
        output.push(context.parens(rightStmt));
      } else {
        output.push(rightStmt);
      }
    }

    // Handle DISTINCT clause - in pretty mode, we'll include it in the SELECT clause
    let distinctPart = '';
    if (node.distinctClause) {
      const distinctClause = ListUtils.unwrapList(node.distinctClause);
      if (distinctClause.length > 0 && Object.keys(distinctClause[0]).length > 0) {
        const clause = distinctClause
          .map(e => this.visit(e as Node, context.spawn('SelectStmt')))
          .join(', ');
        distinctPart = ' DISTINCT ON ' + context.parens(clause);
      } else {
        distinctPart = ' DISTINCT';
      }

      if (!context.isPretty()) {
        if (distinctClause.length > 0 && Object.keys(distinctClause[0]).length > 0) {
          output.push('DISTINCT ON');
          const clause = distinctClause
            .map(e => this.visit(e as Node, context.spawn('SelectStmt')))
            .join(', ');
          output.push(context.parens(clause));
        } else {
          output.push('DISTINCT');
        }
      }
    }

    if (node.targetList) {
      const targetList = ListUtils.unwrapList(node.targetList);
      if (context.isPretty()) {
        if (targetList.length === 1) {
          const targetNode = targetList[0] as Node;
          const target = this.visit(targetNode, context.spawn('SelectStmt'));

          // Check if single target is complex - if so, use multiline format
          if (this.isComplexSelectTarget(targetNode)) {
            output.push('SELECT' + distinctPart);
            output.push(context.indent(target));
          } else {
            output.push('SELECT' + distinctPart + ' ' + target);
          }
        } else {
          const targetStrings = targetList
            .map(e => {
              const targetStr = this.visit(e as Node, context.spawn('SelectStmt'));
              return context.indent(targetStr);
            });
          const formattedTargets = targetStrings.join(',' + context.newline());
          output.push('SELECT' + distinctPart);
          output.push(formattedTargets);
        }
      } else {
        const targets = targetList
          .map(e => this.visit(e as Node, context.spawn('SelectStmt')))
          .join(', ');
        output.push(targets);
      }
    }

    if (node.intoClause) {
      output.push('INTO');
      const persistence = persistenceKeyword(node.intoClause.rel);
      if (persistence) {
        output.push(persistence);
      }
      output.push(this.IntoClause(node.intoClause, context));
    }

    if (node.fromClause) {
      const fromList = ListUtils.unwrapList(node.fromClause);
      const fromItems = fromList
        .map(e => this.deparse(e as Node, context.spawn('SelectStmt')))
        .join(', ');
      output.push('FROM ' + fromItems.trim());
    }

    if (node.whereClause) {
      if (context.isPretty()) {
        output.push('WHERE');
        const whereExpr = this.visit(node.whereClause as Node, context);
        const lines = whereExpr.split(context.newline());
        const indentedLines = lines.map((line, index) => {
          if (index === 0) {
            return context.indent(line);
          }
          return line;
        });
        output.push(indentedLines.join(context.newline()));
      } else {
        output.push('WHERE');
        output.push(this.visit(node.whereClause as Node, context));
      }
    }

    if (node.valuesLists) {
      if (context.isPretty()) {
        output.push('VALUES');
        const lists = ListUtils.unwrapList(node.valuesLists).map(list => {
          const values = ListUtils.unwrapList(list).map(val => this.visit(val as Node, context));
          return context.parens(values.join(', '));
        });
        const indentedTuples = lists.map(tuple => {
          return context.indent(tuple);
        });
        output.push(indentedTuples.join(',\n'));
      } else {
        output.push('VALUES');
        const lists = ListUtils.unwrapList(node.valuesLists).map(list => {
          const values = ListUtils.unwrapList(list).map(val => this.visit(val as Node, context));
          return context.parens(values.join(', '));
        });
        output.push(lists.join(', '));
      }
    }

    if (node.groupClause) {
      const groupList = ListUtils.unwrapList(node.groupClause);
      if (context.isPretty()) {
        const groupItems = groupList
          .map(e => {
            const groupStr = this.visit(e as Node, context.spawn('SelectStmt', { indentLevel: context.indentLevel + 1 }));
            return context.indent(groupStr);
          })
          .join(',' + context.newline());
        output.push('GROUP BY');
        output.push(groupItems);
      } else {
        output.push('GROUP BY');
        const groupItems = groupList
          .map(e => this.visit(e as Node, context.spawn('SelectStmt')))
          .join(', ');
        output.push(groupItems);
      }
    }

    if (node.havingClause) {
      if (context.isPretty()) {
        output.push('HAVING');
        const havingStr = this.visit(node.havingClause as Node, context);
        output.push(context.indent(havingStr));
      } else {
        output.push('HAVING');
        output.push(this.visit(node.havingClause as Node, context));
      }
    }

    if (node.windowClause) {
      output.push('WINDOW');
      const windowList = ListUtils.unwrapList(node.windowClause);
      const windowClauses = windowList
        .map(e => this.visit(e as Node, context))
        .join(', ');
      output.push(windowClauses);
    }

    if (node.sortClause) {
      const sortList = ListUtils.unwrapList(node.sortClause);
      if (context.isPretty()) {
        const sortItems = sortList
          .map(e => {
            const sortStr = this.visit(e as Node, context.spawn('SelectStmt', { indentLevel: context.indentLevel + 1 }));
            return context.indent(sortStr);
          })
          .join(',' + context.newline());
        output.push('ORDER BY');
        output.push(sortItems);
      } else {
        output.push('ORDER BY');
        const sortItems = sortList
          .map(e => this.visit(e as Node, context.spawn('SelectStmt')))
          .join(', ');
        output.push(sortItems);
      }
    }

    if (node.limitOption === 'LIMIT_OPTION_WITH_TIES') {
      const count = node.limitCount;
      if (count) {
        const countSql = this.visit(count, context);
        // FETCH accepts literals and parameters directly, but full expressions need parentheses.
        const fetchCount = 'A_Const' in count || 'ParamRef' in count ? countSql : context.parens(countSql);
        output.push(`FETCH FIRST ${fetchCount} ROWS WITH TIES`);
      } else {
        output.push('FETCH FIRST ROWS WITH TIES');
      }
    } else if (node.limitCount) {
      output.push('LIMIT ' + this.visit(node.limitCount as Node, context));
    }

    if (node.limitOffset) {
      output.push('OFFSET ' + this.visit(node.limitOffset as Node, context));
    }

    if (node.lockingClause) {
      const lockingList = ListUtils.unwrapList(node.lockingClause);
      const lockingClauses = lockingList
        .map(e => this.visit(e as Node, context))
        .join(' ');
      output.push(lockingClauses);
    }

    if (context.isPretty()) {
      const filteredOutput = output.filter(item => item.trim() !== '');
      return filteredOutput.join(context.newline());
    }
    return output.join(' ');
  }

  private isComplexSelectTarget(node: any): boolean {
    if (!node) return false;

    if (node.ResTarget?.val) {
      return this.isComplexExpression(node.ResTarget.val);
    }

    // Always complex: CASE expressions
    if (node.CaseExpr) return true;

    // Always complex: Subqueries and subselects
    if (node.SubLink) return true;

    // Always complex: Boolean tests and expressions
    if (node.NullTest || node.BooleanTest || node.BoolExpr) return true;

    // COALESCE and similar functions - complex if multiple arguments
    if (node.CoalesceExpr) {
      const args = node.CoalesceExpr.args;
      if (args && Array.isArray(args) && args.length > 1) return true;
    }

    // Function calls - complex if multiple args or has clauses
    if (node.FuncCall) {
      const funcCall = node.FuncCall;
      const args = funcCall.args ? (Array.isArray(funcCall.args) ? funcCall.args : [funcCall.args]) : [];

      // Complex if has window clause, filter, order by, etc.
      if (funcCall.over || funcCall.agg_filter || funcCall.agg_order || funcCall.agg_distinct) {
        return true;
      }

      // Complex if multiple arguments
      if (args.length > 1) return true;

      if (args.length === 1) {
        return this.isComplexSelectTarget(args[0]);
      }
    }

    if (node.A_Expr) {
      const expr = node.A_Expr;
      // Check if operands are complex
      if (expr.lexpr && this.isComplexSelectTarget(expr.lexpr)) return true;
      if (expr.rexpr && this.isComplexSelectTarget(expr.rexpr)) return true;
      return false;
    }

    if (node.TypeCast) {
      return this.isComplexSelectTarget(node.TypeCast.arg);
    }

    if (node.A_ArrayExpr) return true;

    if (node.A_Indirection) {
      return this.isComplexSelectTarget(node.A_Indirection.arg);
    }

    if (node.A_Const || node.ColumnRef || node.ParamRef || node.A_Star) {
      return false;
    }

    return false;
  }

  InsertStmt(node: t.InsertStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.withClause) {
      output.push(this.WithClause(node.withClause, context));
    }

    output.push('INSERT INTO');
    output.push(this.RangeVar(node.relation, context));

    if (node.cols) {
      const cols = ListUtils.unwrapList(node.cols);
      const insertContext = context.spawn('InsertStmt', { insertColumns: true });
      const columnNames = cols.map(col => this.visit(col as Node, insertContext));

      if (context.isPretty()) {
        // Always format columns in multiline parentheses for pretty printing
        const indentedColumns = columnNames.map(col => context.indent(col));
        output.push('(\n' + indentedColumns.join(',\n') + '\n)');
      } else {
        output.push(context.parens(columnNames.join(', ')));
      }
    }

    if (node.override === 'OVERRIDING_USER_VALUE') {
      output.push('OVERRIDING USER VALUE');
    } else if (node.override === 'OVERRIDING_SYSTEM_VALUE') {
      output.push('OVERRIDING SYSTEM VALUE');
    }

    if (node.selectStmt) {
      output.push(this.visit(node.selectStmt as Node, context));
    } else if (!node.cols || (node.cols && ListUtils.unwrapList(node.cols).length === 0)) {
      // Handle DEFAULT VALUES case when no columns and no selectStmt
      output.push('DEFAULT VALUES');
    }

    if (node.onConflictClause) {
      output.push('ON CONFLICT');
      if (node.onConflictClause.infer) {
        const infer = node.onConflictClause.infer;

        // Handle ON CONSTRAINT clause
        if (infer.conname) {
          output.push('ON CONSTRAINT');
          output.push(QuoteUtils.quoteIdentifier(infer.conname));
        } else if (infer.indexElems) {
          const elems = ListUtils.unwrapList(infer.indexElems);
          const indexElems = elems.map(elem => this.visit(elem as Node, context));
          output.push(context.parens(indexElems.join(', ')));
        }

        // Handle WHERE clause for conflict detection
        if (infer.whereClause) {
          output.push('WHERE');
          output.push(this.visit(infer.whereClause as Node, context));
        }
      }

      if (node.onConflictClause.action === 'ONCONFLICT_UPDATE') {
        output.push('DO UPDATE SET');
        const targetList = ListUtils.unwrapList(node.onConflictClause.targetList);

        if (targetList && targetList.length) {
          const firstTarget = targetList[0];

          if (firstTarget.ResTarget?.val?.MultiAssignRef && targetList.every(target => target.ResTarget?.val?.MultiAssignRef)) {
            const sortedTargets = targetList.sort((a, b) => a.ResTarget.val.MultiAssignRef.colno - b.ResTarget.val.MultiAssignRef.colno);
            const names = sortedTargets.map(target => QuoteUtils.quoteIdentifier(target.ResTarget.name));
            output.push(context.parens(names.join(', ')));
            output.push('=');
            output.push(this.visit(firstTarget.ResTarget.val.MultiAssignRef.source, context));
          } else {
            const updateContext = context.spawn('UpdateStmt', { update: true });
            const targets = targetList.map(target => this.visit(target as Node, updateContext));
            if (context.isPretty()) {
              // Put each assignment on its own line for pretty printing
              const indentedTargets = targets.map(target => context.indent(target));
              output[output.length - 1] += '\n' + indentedTargets.join(',\n');
            } else {
              output.push(targets.join(', '));
            }
          }
        }

        if (node.onConflictClause.whereClause) {
          output.push('WHERE');
          output.push(this.visit(node.onConflictClause.whereClause as Node, context));
        }
      } else if (node.onConflictClause.action === 'ONCONFLICT_NOTHING') {
        output.push('DO NOTHING');
      }
    }

    if (node.returningClause) {
      output.push(this.ReturningClause(node.returningClause, context));
    }

    return output.join(' ');
  }

  UpdateStmt(node: t.UpdateStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.withClause) {
      output.push(this.WithClause(node.withClause, context));
    }

    output.push('UPDATE');
    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }
    output.push('SET');

    if (node.targetList && node.targetList.length > 0) {
      output.push(this.formatUpdateAssignments(node.targetList, context));
    }

    if (node.fromClause) {
      output.push('FROM');
      const fromList = ListUtils.unwrapList(node.fromClause);
      const fromItems = fromList.map(item => this.visit(item, context));
      output.push(fromItems.join(', '));
    }

    if (node.whereClause) {
      output.push('WHERE');
      output.push(this.visit(node.whereClause, context));
    }

    if (node.returningClause) {
      output.push(this.ReturningClause(node.returningClause, context));
    }

    return output.join(' ');
  }

  private formatUpdateAssignments(targets: Node[], context: DeparserContext): string {
    const targetList = ListUtils.unwrapList(targets);
    const processedTargets = new Set<number>();
    const assignmentParts: string[] = [];

    for (let i = 0; i < targetList.length; i++) {
      if (processedTargets.has(i)) continue;

      const target = targetList[i];
      const multiAssignRef = target.ResTarget?.val?.MultiAssignRef;

      if (multiAssignRef) {
        const relatedTargets = [];
        for (let j = i; j < targetList.length; j++) {
          const otherTarget = targetList[j];
          const otherMultiAssignRef = otherTarget.ResTarget?.val?.MultiAssignRef;

          if (otherMultiAssignRef &&
              JSON.stringify(otherMultiAssignRef.source) === JSON.stringify(multiAssignRef.source)) {
            relatedTargets.push(otherTarget);
            processedTargets.add(j);
          }
        }

        const names = relatedTargets.map(t => QuoteUtils.quoteIdentifier(t.ResTarget.name));
        assignmentParts.push(`${context.parens(names.join(', '))} = ${this.visit(multiAssignRef.source, context)}`);
      } else {
        assignmentParts.push(this.visit(target, context.spawn('UpdateStmt', { update: true })));
        processedTargets.add(i);
      }
    }

    return assignmentParts.join(', ');
  }

  DeleteStmt(node: t.DeleteStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.withClause) {
      output.push(this.WithClause(node.withClause, context));
    }

    output.push('DELETE');
    output.push('FROM');

    if (!node.relation) {
      throw new Error('DeleteStmt requires a relation');
    }
    output.push(this.RangeVar(node.relation, context));

    if (node.usingClause) {
      output.push('USING');
      const usingItems = ListUtils.unwrapList(node.usingClause)
        .filter(item => item != null && this.getNodeType(item) !== 'undefined')
        .map(item => this.visit(item, context))
        .filter(item => item && item.trim());
      if (usingItems.length > 0) {
        output.push(usingItems.join(', '));
      }
    }

    if (node.whereClause) {
      output.push('WHERE');
      output.push(this.visit(node.whereClause, context));
    }

    if (node.returningClause) {
      output.push(this.ReturningClause(node.returningClause, context));
    }

    return output.join(' ');
  }

  WithClause(node: t.WithClause, context: DeparserContext): string {
    const output: string[] = ['WITH'];

    if (node.recursive) {
      output.push('RECURSIVE');
    }

    if (node.ctes && node.ctes.length > 0) {
      const ctes = ListUtils.unwrapList(node.ctes);
      if (context.isPretty()) {
        const cteStrings = ctes.map((cte, index) => {
          const cteStr = this.visit(cte, context);
          const prefix = index === 0 ? context.newline() : ',' + context.newline();
          return prefix + context.indent(cteStr);
        });
        output.push(cteStrings.join(''));
      } else {
        const cteStrings = ctes.map(cte => this.visit(cte, context));
        output.push(cteStrings.join(', '));
      }
    }

    return output.join(' ');
  }

  ResTarget(node: t.ResTarget, context: DeparserContext): string {
    const output: string[] = [];

    if (context.update && node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));

      // Handle indirection (array indexing, field access, etc.)
      if (node.indirection && node.indirection.length > 0) {
        const indirectionStrs = ListUtils.unwrapList(node.indirection).map(item => {
          if (item.String) {
            return `.${QuoteUtils.quoteIdentifierAfterDot(nameOf(item))}`;
          }
          return this.visit(item, context);
        });
        output.push(indirectionStrs.join(''));
      }

      output.push('=');
      if (node.val) {
        output.push(this.deparse(node.val, context));
      }
    } else if (context.insertColumns && node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));

      // Handle indirection for INSERT column lists (e.g., q.c1.r)
      if (node.indirection && node.indirection.length > 0) {
        const indirectionStrs = ListUtils.unwrapList(node.indirection).map(item => {
          if (item.String) {
            return `.${QuoteUtils.quoteIdentifierAfterDot(nameOf(item))}`;
          }
          return this.visit(item, context);
        });
        output.push(indirectionStrs.join(''));
      }
    } else {
      if (node.val) {
        output.push(this.deparse(node.val, context));
      }

      if (node.name) {
        output.push('AS');
        output.push(QuoteUtils.quoteIdentifier(node.name));
      }
    }

    return output.join(' ');
  }

  ReturningClause(node: t.ReturningClause, context: DeparserContext): string {
    const output: string[] = ['RETURNING'];

    if (node.options && node.options.length > 0) {
      const options = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, context));
      output.push(`WITH (${options.join(', ')})`);
    }

    if (node.exprs && node.exprs.length > 0) {
      output.push(this.deparseReturningList(node.exprs, context));
    }

    return output.join(' ');
  }

  ReturningOption(node: t.ReturningOption, context: DeparserContext): string {
    const keyword = node.option === 'RETURNING_OPTION_NEW' ? 'NEW' : 'OLD';
    return `${keyword} AS ${QuoteUtils.quoteIdentifier(node.value)}`;
  }

  private deparseReturningList(list: t.Node[], context: DeparserContext): string {
    return ListUtils.unwrapList(list)
      .filter(item => item != null && this.getNodeType(item) !== 'undefined')
      .map(item => {
        if (this.getNodeType(item) === 'ResTarget') {
          const resTarget = this.getNodeData(item) as any;
          const val = resTarget.val ? this.visit(resTarget.val, context) : '';
          const alias = resTarget.name ? ` AS ${QuoteUtils.quoteIdentifier(resTarget.name)}` : '';
          return val + alias;
        }
        return this.visit(item, context);
      })
      .filter(item => item && item.trim())
      .join(', ');
  }

  WindowDef(node: t.WindowDef, context: DeparserContext): string {
    const output: string[] = [];

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    }

    const windowParts: string[] = [];

    if (node.refname) {
      windowParts.push(QuoteUtils.quoteIdentifier(node.refname));
    }

    if (node.partitionClause) {
      const partitions = ListUtils.unwrapList(node.partitionClause);
      const partitionStrs = partitions.map(p => this.visit(p, context));
      windowParts.push(`PARTITION BY ${partitionStrs.join(', ')}`);
    }

    if (node.orderClause) {
      const orders = ListUtils.unwrapList(node.orderClause);
      const orderStrs = orders.map(o => this.visit(o, context));
      windowParts.push(`ORDER BY ${orderStrs.join(', ')}`);
    }

    const frameClause = this.formatWindowFrame(node, context.spawn('WindowDef'));
    if (frameClause) {
      windowParts.push(frameClause);
    }

    if (windowParts.length > 0) {
      if (node.name) {
        output.push('AS');
      }
      output.push(`(${windowParts.join(' ')})`);
    } else if (node.name) {
      output.push('AS');
      output.push('()');
    } else if (output.length === 0) {
      output.push('()');
    }

    return output.join(' ');
  }

  SortBy(node: t.SortBy, context: DeparserContext): string {
    const output: string[] = [];

    if (node.node) {
      output.push(this.visit(node.node, context));
    }

    if (node.sortby_dir === 'SORTBY_USING' && node.useOp) {
      output.push('USING', this.deparseOperatorName(ListUtils.unwrapList(node.useOp), context));
    } else if (node.sortby_dir === 'SORTBY_ASC') {
      output.push('ASC');
    } else if (node.sortby_dir === 'SORTBY_DESC') {
      output.push('DESC');
    }

    if (node.sortby_nulls === 'SORTBY_NULLS_FIRST') {
      output.push('NULLS FIRST');
    } else if (node.sortby_nulls === 'SORTBY_NULLS_LAST') {
      output.push('NULLS LAST');
    }

    return output.join(' ');
  }

  GroupingSet(node: t.GroupingSet, context: DeparserContext): string {
    switch (node.kind) {
    case 'GROUPING_SET_EMPTY':
      return '()';
    case 'GROUPING_SET_SIMPLE':
      // Not present in raw parse trees
      return '';
    case 'GROUPING_SET_ROLLUP':
      const rollupContent = ListUtils.unwrapList(node.content);
      const rollupStrs = rollupContent.map(c => this.visit(c, context));
      return `ROLLUP (${rollupStrs.join(', ')})`;
    case 'GROUPING_SET_CUBE':
      const cubeContent = ListUtils.unwrapList(node.content);
      const cubeStrs = cubeContent.map(c => this.visit(c, context));
      return `CUBE (${cubeStrs.join(', ')})`;
    case 'GROUPING_SET_SETS':
      const setsContent = ListUtils.unwrapList(node.content);
      const setsStrs = setsContent.map(c => this.visit(c, context));
      return `GROUPING SETS (${setsStrs.join(', ')})`;
    default:
      return '';
    }
  }

  CommonTableExpr(node: t.CommonTableExpr, context: DeparserContext): string {
    const output: string[] = [];

    if (node.ctename) {
      output.push(QuoteUtils.quoteIdentifier(node.ctename));
    }

    if (node.aliascolnames) {
      const colnames = ListUtils.unwrapList(node.aliascolnames);
      const colnameStrs = colnames.map(col => this.visit(col, context));
      // Don't add space before column list parentheses to match original formatting
      output[output.length - 1] += context.parens(colnameStrs.join(', '));
    }

    output.push('AS');

    const materialized = keywordFor(node.ctematerialized || 'CTEMaterializeDefault', cteMaterializeKeywords, 'CTE materialization');
    if (materialized) {
      output.push(materialized);
    }

    if (node.ctequery) {
      output.push(context.parens(this.visit(node.ctequery, context)));
    }

    if (node.search_clause) {
      const sc = node.search_clause;
      const cols = ListUtils.unwrapList(sc.search_col_list).map(c => this.visit(c, context));
      output.push('SEARCH', sc.search_breadth_first ? 'BREADTH' : 'DEPTH', 'FIRST BY');
      output.push(cols.join(', '));
      output.push('SET', QuoteUtils.quoteIdentifier(sc.search_seq_column));
    }

    if (node.cycle_clause) {
      const cc = node.cycle_clause;
      const cols = ListUtils.unwrapList(cc.cycle_col_list).map(c => this.visit(c, context));
      output.push('CYCLE', cols.join(', '));
      output.push('SET', QuoteUtils.quoteIdentifier(cc.cycle_mark_column));
      if (cc.cycle_mark_value && cc.cycle_mark_default) {
        output.push('TO', this.formatAexprConst(cc.cycle_mark_value, context));
        output.push('DEFAULT', this.formatAexprConst(cc.cycle_mark_default, context));
      }
      output.push('USING', QuoteUtils.quoteIdentifier(cc.cycle_path_column));
    }

    return output.join(' ');
  }

  // Renders a constant in the restricted AexprConst grammar (e.g. `point '(1,1)'`
  // rather than `CAST('(1,1)' AS point)`).
  private formatAexprConst(node: Node, context: DeparserContext): string {
    const cast = (node as any).TypeCast;
    if (cast?.arg?.A_Const?.sval && cast.typeName) {
      return `${this.TypeName(cast.typeName, context)} ${this.visit(cast.arg, context)}`;
    }
    return this.visit(node, context);
  }

  LockingClause(node: any, context: DeparserContext): string {
    const output: string[] = [];

    switch (node.strength) {
    case 'LCS_FORUPDATE':
      output.push('FOR UPDATE');
      break;
    case 'LCS_FORSHARE':
      output.push('FOR SHARE');
      break;
    case 'LCS_FORKEYSHARE':
      output.push('FOR KEY SHARE');
      break;
    case 'LCS_FORNOKEYUPDATE':
      output.push('FOR NO KEY UPDATE');
      break;
    default:
      throw new Error(`Unsupported locking strength: ${node.strength}`);
    }

    if (node.lockedRels && node.lockedRels.length > 0) {
      output.push('OF');
      const relations = ListUtils.unwrapList(node.lockedRels)
        .map(rel => this.visit(rel as Node, context))
        .join(', ');
      output.push(relations);
    }

    const waitPolicy = keywordFor(node.waitPolicy || 'LockWaitBlock', lockWaitKeywords, 'lock wait policy');
    if (waitPolicy) {
      output.push(waitPolicy);
    }

    return output.join(' ');
  }

  JoinExpr(node: t.JoinExpr, context: DeparserContext): string {
    const output: string[] = [];

    if (node.larg) {
      output.push(this.visit(node.larg, context));
    }

    let joinStr = '';
    if (node.isNatural) {
      joinStr = 'NATURAL ';
    }

    switch (node.jointype) {
    case 'JOIN_INNER':
      if (node.isNatural) {
        joinStr += 'JOIN';
      }
      else if (!node.quals && (!node.usingClause || node.usingClause.length === 0)) {
        joinStr += 'CROSS JOIN';
      } else {
        joinStr += 'JOIN';
      }
      break;
    case 'JOIN_LEFT':
      joinStr += 'LEFT JOIN';
      break;
    case 'JOIN_FULL':
      joinStr += 'FULL JOIN';
      break;
    case 'JOIN_RIGHT':
      joinStr += 'RIGHT JOIN';
      break;
    default:
      joinStr += 'JOIN';
    }

    if (node.rarg) {
      let rargStr = this.visit(node.rarg, context);

      if (node.rarg && 'JoinExpr' in node.rarg && !node.rarg.JoinExpr.alias) {
        rargStr = `(${rargStr})`;
      }

      if (context.isPretty()) {
        output.push(context.newline() + joinStr + ' ' + rargStr);
      } else {
        output.push(joinStr + ' ' + rargStr);
      }
    } else {
      if (context.isPretty()) {
        output.push(context.newline() + joinStr);
      } else {
        output.push(joinStr);
      }
    }

    if (node.usingClause && node.usingClause.length > 0) {
      const usingList = ListUtils.unwrapList(node.usingClause);
      const columnNames = usingList.map(col => this.visit(col, context));
      if (context.isPretty()) {
        output.push(` USING (${columnNames.join(', ')})`);
      } else {
        output.push(`USING (${columnNames.join(', ')})`);
      }
    } else if (node.quals) {
      const qualsStr = this.visit(node.quals, context);
      if (context.isPretty()) {
        // For complex JOIN conditions, format with proper indentation
        if (qualsStr.includes('AND') || qualsStr.includes('OR') || qualsStr.length > 50) {
          output.push(` ON${context.newline()}${context.indent(qualsStr)}`);
        } else {
          output.push(` ON ${qualsStr}`);
        }
      } else {
        output.push(`ON ${qualsStr}`);
      }
    }

    let result;
    if (context.isPretty()) {
      result = output.join('');
    } else {
      result = output.join(' ');
    }

    if (node.join_using_alias && node.join_using_alias.aliasname) {
      let aliasStr = QuoteUtils.quoteIdentifier(node.join_using_alias.aliasname);
      if (node.join_using_alias.colnames && node.join_using_alias.colnames.length > 0) {
        const colNames = ListUtils.unwrapList(node.join_using_alias.colnames);
        const columnList = colNames.map(col => this.visit(col, context)).join(', ');
        aliasStr += `(${columnList})`;
      }
      result += ` AS ${aliasStr}`;
    }

    if (node.alias && node.alias.aliasname) {
      let aliasStr = QuoteUtils.quoteIdentifier(node.alias.aliasname);
      if (node.alias.colnames && node.alias.colnames.length > 0) {
        const colNames = ListUtils.unwrapList(node.alias.colnames);
        const columnList = colNames.map(col => this.visit(col, context)).join(', ');
        aliasStr += `(${columnList})`;
      }
      result = `(${result}) ${aliasStr}`;
    }

    return result;
  }

  FromExpr(node: t.FromExpr, context: DeparserContext): string {
    const fromlist = ListUtils.unwrapList(node.fromlist);
    const fromStrs = fromlist.map(item => this.visit(item, context));

    let result = fromStrs.join(', ');

    if (node.quals) {
      result += ` WHERE ${this.visit(node.quals, context)}`;
    }

    return result;
  }

  ReturnStmt(node: t.ReturnStmt, context: DeparserContext): string {
    const output: string[] = ['RETURN'];

    if (node.returnval) {
      const returnValue = this.visit(node.returnval, context);
      output.push(returnValue);
    }

    return output.join(' ');
  }

  PLAssignStmt(node: t.PLAssignStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.name) {
      let nameWithIndirection = QuoteUtils.quoteIdentifier(node.name);

      if (node.indirection && node.indirection.length > 0) {
        const indirectionStr = node.indirection
          .map((ind: any) => this.visit(ind, context))
          .join('');
        nameWithIndirection += indirectionStr;
      }

      output.push(nameWithIndirection);
    }

    output.push(':=');

    if (node.val) {
      const valAny = node.val as any;
      if (valAny.targetList) {
        output.push('SELECT');
        const targets = ListUtils.unwrapList(valAny.targetList)
          .map(target => this.visit(target, context))
          .join(', ');
        output.push(targets);
      } else {
        const valueStr = this.visit(node.val as any, context);
        output.push(valueStr);
      }
    }

    return output.join(' ');
  }

  SetOperationStmt(node: t.SetOperationStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.larg) {
      output.push(this.visit(node.larg, context));
    }

    if (node.op) {
      switch (node.op) {
      case 'SETOP_UNION':
        output.push(node.all ? 'UNION ALL' : 'UNION');
        break;
      case 'SETOP_INTERSECT':
        output.push(node.all ? 'INTERSECT ALL' : 'INTERSECT');
        break;
      case 'SETOP_EXCEPT':
        output.push(node.all ? 'EXCEPT ALL' : 'EXCEPT');
        break;
      default:
        throw new Error(`Unsupported SetOperation: ${node.op}`);
      }
    }

    if (node.rarg) {
      output.push(this.visit(node.rarg, context));
    }

    return output.join(' ');
  }

  MergeStmt(node: t.MergeStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.withClause) {
      output.push(this.WithClause(node.withClause, context));
    }

    output.push('MERGE INTO');

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }

    if (node.sourceRelation) {
      output.push('USING');
      output.push(this.visit(node.sourceRelation, context));
    }

    if (node.joinCondition) {
      output.push('ON');
      output.push(this.visit(node.joinCondition, context));
    }

    if (node.mergeWhenClauses && node.mergeWhenClauses.length > 0) {
      const whenClauses = ListUtils.unwrapList(node.mergeWhenClauses)
        .map(clause => this.visit(clause, context))
        .join(' ');
      output.push(whenClauses);
    }

    if (node.returningClause) {
      output.push(this.ReturningClause(node.returningClause, context));
    }

    return output.join(' ');
  }

  MergeSupportFunc(node: t.MergeSupportFunc, context: DeparserContext): string {
    return 'merge_action()';
  }

  MergeWhenClause(node: t.MergeWhenClause, context: DeparserContext): string {
    const output: string[] = ['WHEN'];

    switch (node.matchKind) {
    case 'MERGE_WHEN_MATCHED':
      output.push('MATCHED');
      break;
    case 'MERGE_WHEN_NOT_MATCHED_BY_SOURCE':
      output.push('NOT MATCHED BY SOURCE');
      break;
    case 'MERGE_WHEN_NOT_MATCHED_BY_TARGET':
      output.push('NOT MATCHED');
      break;
    }

    if (node.condition) {
      output.push('AND');
      output.push(this.visit(node.condition, context));
    }

    output.push('THEN');

    switch (node.commandType) {
    case 'CMD_UPDATE': {
      output.push('UPDATE SET');
      if (node.targetList && node.targetList.length > 0) {
        output.push(this.formatUpdateAssignments(node.targetList, context));
      }
      break;
    }
    case 'CMD_INSERT': {
      output.push('INSERT');
      const targetList = ListUtils.unwrapList(node.targetList);
      if (targetList.length > 0) {
        const columns = targetList
          .map(target => QuoteUtils.quoteIdentifier(target.ResTarget?.name))
          .join(', ');
        output.push(`(${columns})`);
      }
      if (node.override === 'OVERRIDING_USER_VALUE') {
        output.push('OVERRIDING USER VALUE');
      } else if (node.override === 'OVERRIDING_SYSTEM_VALUE') {
        output.push('OVERRIDING SYSTEM VALUE');
      }
      const values = ListUtils.unwrapList(node.values);
      if (values.length > 0) {
        const valueItems = values
          .map(value => this.visit(value, context))
          .join(', ');
        output.push(`VALUES (${valueItems})`);
      } else {
        output.push('DEFAULT VALUES');
      }
      break;
    }
    case 'CMD_DELETE':
      output.push('DELETE');
      break;
    case 'CMD_NOTHING':
      output.push('DO NOTHING');
      break;
    }

    return output.join(' ');
  }

  IntoClause(node: t.IntoClause, context: DeparserContext): string {
    const output: string[] = [];

    if (node.rel) {
      output.push(this.RangeVar(node.rel, context));
    }

    if (node.colNames && node.colNames.length > 0) {
      const columns = ListUtils.unwrapList(node.colNames)
        .map(col => this.visit(col, context))
        .join(', ');
      output.push(`(${columns})`);
    }

    if (node.accessMethod) {
      output.push('USING', QuoteUtils.quoteIdentifier(node.accessMethod));
    }

    if (node.options && node.options.length > 0) {
      output.push('WITH');
      const options = ListUtils.unwrapList(node.options)
        .map(opt => this.visit(opt, context))
        .join(', ');
      output.push(`(${options})`);
    }

    if (node.onCommit && node.onCommit !== 'ONCOMMIT_NOOP') {
      output.push('ON COMMIT');
      switch (node.onCommit) {
      case 'ONCOMMIT_PRESERVE_ROWS':
        output.push('PRESERVE ROWS');
        break;
      case 'ONCOMMIT_DELETE_ROWS':
        output.push('DELETE ROWS');
        break;
      case 'ONCOMMIT_DROP':
        output.push('DROP');
        break;
      }
    }

    if (node.tableSpaceName) {
      output.push('TABLESPACE', QuoteUtils.quoteIdentifier(node.tableSpaceName));
    }

    return output.join(' ');
  }

  OnConflictExpr(node: t.OnConflictExpr, context: DeparserContext): string {
    const output: string[] = ['ON CONFLICT'];

    if (node.arbiterElems && node.arbiterElems.length > 0) {
      const arbiters = ListUtils.unwrapList(node.arbiterElems)
        .map(elem => this.visit(elem, context))
        .join(', ');
      output.push(`(${arbiters})`);
    }

    if (node.arbiterWhere) {
      output.push('WHERE');
      output.push(this.visit(node.arbiterWhere, context));
    }

    if (node.action === 'ONCONFLICT_NOTHING') {
      output.push('DO NOTHING');
    } else if (node.action === 'ONCONFLICT_UPDATE') {
      output.push('DO UPDATE SET');
      if (node.onConflictSet && node.onConflictSet.length > 0) {
        const updates = ListUtils.unwrapList(node.onConflictSet)
          .map(set => this.visit(set, context))
          .join(', ');
        output.push(updates);
      }

      if (node.onConflictWhere) {
        output.push('WHERE');
        output.push(this.visit(node.onConflictWhere, context));
      }
    }

    return output.join(' ');
  }

  RangeFunction(node: t.RangeFunction, context: DeparserContext): string {
    const output: string[] = [];

    if (node.lateral) {
      output.push('LATERAL');
    }

    if (node.is_rowsfrom) {
      output.push('ROWS FROM');

      if (node.functions && node.functions.length > 0) {
        const functionStrs = ListUtils.unwrapList(node.functions)
          .filter(func => func != null)
          .map(func => {
            const nodeType = this.getNodeType(func);
            if (nodeType === 'List') {
              // Handle List containing [FuncCall, List of ColumnDefs]
              const listData = this.getNodeData(func) as any;
              if (listData && listData.items && Array.isArray(listData.items)) {
                const items = listData.items;
                if (items.length >= 2) {
                  const funcCall = this.visit(items[0], context);
                  const coldefList = this.getNodeData(items[1]) as any;
                  if (coldefList && coldefList.items && Array.isArray(coldefList.items)) {
                    const coldefs = coldefList.items
                      .map((coldef: any) => this.visit(coldef, context))
                      .filter((str: string) => str && str.trim());
                    if (coldefs.length > 0) {
                      return `${funcCall} AS (${coldefs.join(', ')})`;
                    }
                  }
                  return funcCall;
                } else if (items.length === 1) {
                  return this.visit(items[0], context);
                }
              }
            }
            return this.visit(func, context);
          })
          .filter(str => str && str.trim());

        if (functionStrs.length > 0) {
          output.push(`(${functionStrs.join(', ')})`);
        }
      }
    } else {
      if (node.functions && node.functions.length > 0) {
        const functionStrs = ListUtils.unwrapList(node.functions)
          .filter(func => func != null)
          .map(func => {
            const nodeType = this.getNodeType(func);
            if (nodeType === 'List') {
              // Handle List containing [FuncCall, potentially empty second item]
              const listData = this.getNodeData(func) as any;
              if (listData && listData.items && Array.isArray(listData.items)) {
                const items = listData.items;
                if (items.length >= 1) {
                  return this.visit(items[0], context);
                }
              }
            }
            return this.visit(func, context);
          })
          .filter(str => str && str.trim());
        if (functionStrs.length > 0) {
          output.push(functionStrs.join(', '));
        }
      }
    }

    if (node.ordinality) {
      output.push('WITH ORDINALITY');
    }

    // Handle alias and column definitions together for proper PostgreSQL syntax
    if (node.alias) {
      if (node.coldeflist && node.coldeflist.length > 0) {
        const aliasName = QuoteUtils.quoteIdentifier(node.alias.aliasname);
        const coldefs = ListUtils.unwrapList(node.coldeflist)
          .map(coldef => this.visit(coldef, context))
          .filter(str => str && str.trim());
        output.push(`${aliasName} (${coldefs.join(', ')})`);
      } else {
        // Regular alias without column definitions
        output.push(this.Alias(node.alias, context));
      }
    } else if (node.coldeflist && node.coldeflist.length > 0) {
      const coldefs = ListUtils.unwrapList(node.coldeflist)
        .map(coldef => this.visit(coldef, context))
        .filter(str => str && str.trim());
      output.push(`AS (${coldefs.join(', ')})`);
    }

    return output.join(' ');
  }

  RangeTableSample(node: t.RangeTableSample, context: DeparserContext): string {
    const output: string[] = [];

    if (node.relation) {
      output.push(this.visit(node.relation as any, context));
    }

    output.push('TABLESAMPLE');

    if (node.method && node.method.length > 0) {
      const methodParts = node.method.map((m: any) => this.visit(m, context));
      output.push(methodParts.join('.'));
    }

    if (node.args && node.args.length > 0) {
      const argStrs = node.args.map((arg: any) => this.visit(arg, context));
      output.push(`(${argStrs.join(', ')})`);
    }

    if (node.repeatable) {
      output.push('REPEATABLE');
      output.push(`(${this.visit(node.repeatable as any, context)})`);
    }

    return output.join(' ');
  }

  RangeSubselect(node: t.RangeSubselect, context: DeparserContext): string {
    const output: string[] = [];

    if (node.lateral) {
      output.push('LATERAL');
    }

    if (node.subquery) {
      output.push('(');
      output.push(this.visit(node.subquery, context));
      output.push(')');
    }

    if (node.alias) {
      output.push(this.Alias(node.alias, context));
    }

    return output.join(' ');
  }

  MultiAssignRef(node: t.MultiAssignRef, context: DeparserContext): string {
    const output: string[] = [];

    if (node.source) {
      output.push(this.visit(node.source, context));
    }

    if (node.colno > 0) {
      output.push(`[${node.colno}]`);
    }

    return output.join('');
  }

  CurrentOfExpr(node: t.CurrentOfExpr, context: DeparserContext): string {
    const output: string[] = ['CURRENT OF'];

    if (node.cursor_name) {
      output.push(QuoteUtils.quoteIdentifier(node.cursor_name));
    }

    if (node.cursor_param > 0) {
      output.push(`$${node.cursor_param}`);
    }

    return output.join(' ');
  }
}
