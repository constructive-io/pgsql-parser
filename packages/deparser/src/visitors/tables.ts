import { QuoteUtils } from '@pgsql/quotes';
import { Node } from '@pgsql/types';
import * as t from '@pgsql/types';

import { keywordFor, keywordValue, persistenceKeyword, validateOptionName } from '../utils/keywords';
import { ListUtils } from '../utils/list-utils';
import { nameOf } from '../utils/node-utils';
import { DeparserContext } from './base';
import { sequenceOptionNames } from './core';
import { QueryVisitors } from './queries';

const identityWhenKeywords = { a: 'ALWAYS', d: 'BY DEFAULT' };

const generatedKindKeywords = { s: 'STORED', v: 'VIRTUAL' };

const foreignKeyMatchKeywords = { f: 'MATCH FULL', p: 'MATCH PARTIAL', s: '' };

const foreignKeyActionKeywords = { a: '', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL', d: 'SET DEFAULT' };

const partitionStrategyKeywords = {
  PARTITION_STRATEGY_HASH: 'HASH',
  PARTITION_STRATEGY_LIST: 'LIST',
  PARTITION_STRATEGY_RANGE: 'RANGE'
};

// Tables, columns, constraints, indexes, views, sequences, triggers and policies
export abstract class TableVisitors extends QueryVisitors {
  ATAlterConstraint(node: t.ATAlterConstraint, context: DeparserContext): string {
    const output: string[] = ['ALTER CONSTRAINT'];

    if (node.conname) {
      output.push(QuoteUtils.quoteIdentifier(node.conname));
    }

    if (node.alterEnforceability) {
      output.push(node.is_enforced ? 'ENFORCED' : 'NOT ENFORCED');
    }

    if (node.alterDeferrability) {
      output.push(node.deferrable ? 'DEFERRABLE' : 'NOT DEFERRABLE');
      if (node.initdeferred) {
        output.push('INITIALLY DEFERRED');
      }
    }

    if (node.alterInheritability) {
      output.push(node.noinherit ? 'NO INHERIT' : 'INHERIT');
    }

    return output.join(' ');
  }

  private deparseKeyAttrs(attrs: t.Node[], withPeriod: boolean | undefined, context: DeparserContext): string {
    const items = ListUtils.unwrapList(attrs).map(attr => this.visit(attr, context));
    if (withPeriod && items.length > 0) {
      items[items.length - 1] = `PERIOD ${items[items.length - 1]}`;
    }
    return items.join(', ');
  }

  CreateStmt(node: t.CreateStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    const persistence = persistenceKeyword(node.relation);
    if (persistence) {
      output.push(persistence);
    }

    if (node.if_not_exists) {
      output.push('TABLE IF NOT EXISTS');
    } else {
      output.push('TABLE');
    }

    output.push(this.RangeVar(node.relation, context));

    // Handle typed tables (CREATE TABLE ... OF typename)
    if (node.ofTypename) {
      output.push('OF');
      output.push(this.TypeName(node.ofTypename, context));

      // Handle additional constraints for typed tables
      if (node.tableElts) {
        const elements = ListUtils.unwrapList(node.tableElts);
        const elementStrs = elements.map(el => {
          return this.deparse(el, context);
        });
        output.push(context.parens(elementStrs.join(', ')));
      }
    } else if (node.tableElts && !node.partbound) {
      const elements = ListUtils.unwrapList(node.tableElts);
      const elementStrs = elements.map(el => {
        return this.deparse(el, context.spawn('CreateStmt'));
      });

      if (context.isPretty()) {
        const formattedElements = elementStrs.map(el => {
          const trimmedEl = el.trim();
          // Remove leading newlines from constraint elements to avoid extra blank lines
          if (trimmedEl.startsWith('\n')) {
            return context.indent(trimmedEl.substring(1));
          }
          return context.indent(trimmedEl);
        }).join(',' + context.newline());
        output.push('(' + context.newline() + formattedElements + context.newline() + ')');
      } else {
        output.push(context.parens(elementStrs.join(', ')));
      }
    }else if (!node.partbound) {
      output.push(context.parens(''));
    }

    if (node.partbound && node.inhRelations && node.inhRelations.length > 0) {
      output.push('PARTITION OF');
      const inherits = ListUtils.unwrapList(node.inhRelations);
      const inheritStrs = inherits.map(rel => this.visit(rel, context));
      output.push(inheritStrs[0]);

      if (node.tableElts) {
        const elementStrs = ListUtils.unwrapList(node.tableElts).map(el => {
          return this.deparse(el, context.spawn('CreateStmt'));
        });
        output.push(context.parens(elementStrs.join(', ')));
      }

      output.push(this.partitionBound(node.partbound, context));
    } else if (node.inhRelations) {
      output.push('INHERITS');
      const inherits = ListUtils.unwrapList(node.inhRelations);
      const inheritStrs = inherits.map(rel => this.visit(rel, context));
      output.push(context.parens(inheritStrs.join(', ')));
    }

    if (node.partspec) {
      output.push('PARTITION BY');
      output.push(keywordFor(node.partspec.strategy, partitionStrategyKeywords, 'partition strategy'));
      if (node.partspec.partParams && node.partspec.partParams.length > 0) {
        const partParams = ListUtils.unwrapList(node.partspec.partParams)
          .map(param => this.visit(param, context))
          .join(', ');
        output.push(`(${partParams})`);
      }
    }

    if (node.accessMethod) {
      output.push('USING', QuoteUtils.quoteIdentifier(node.accessMethod));
    }

    // Handle table options like WITH (fillfactor=10)
    if (node.options && node.options.length > 0) {
      const createStmtContext = context.spawn('CreateStmt');
      const optionStrs = node.options.map((option: any) => {
        return this.deparse(option, createStmtContext);
      });
      output.push('WITH', `(${optionStrs.join(', ')})`);
    }

    if (node.oncommit && node.oncommit !== 'ONCOMMIT_NOOP') {
      output.push('ON COMMIT');
      switch (node.oncommit) {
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

    if (node.tablespacename) {
      output.push('TABLESPACE', QuoteUtils.quoteIdentifier(node.tablespacename));
    }

    return output.join(' ');
  }

  ColumnDef(node: t.ColumnDef, context: DeparserContext): string {
    const output: string[] = [];

    if (node.colname) {
      output.push(node.typeName
        ? QuoteUtils.quoteIdentifierBeforeType(node.colname)
        : QuoteUtils.quoteIdentifier(node.colname));
    }

    if (node.typeName) {
      output.push(this.TypeName(node.typeName, context));
    }

    if (node.storage_name) {
      output.push('STORAGE', QuoteUtils.keywordOrIdentifier(node.storage_name, ['default']));
    }

    if (node.compression) {
      output.push('COMPRESSION', QuoteUtils.quoteIdentifier(node.compression));
    }

    if (node.fdwoptions && node.fdwoptions.length > 0) {
      output.push('OPTIONS');
      const columnContext = context.spawn('ColumnDef');
      const options = ListUtils.unwrapList(node.fdwoptions).map(opt => this.visit(opt, columnContext));
      output.push(`(${options.join(', ')})`);
    }

    if (node.collClause) {
      output.push(this.CollateClause(node.collClause, context));
    }

    if (node.constraints) {
      const constraints = ListUtils.unwrapList(node.constraints);
      const constraintStrs = constraints.map(constraint => {
        const columnConstraintContext = context.spawn('ColumnDef', { isColumnConstraint: true });
        return this.visit(constraint, columnConstraintContext);
      });
      output.push(...constraintStrs);
    }

    if (node.raw_default) {
      output.push('DEFAULT');
      output.push(this.visit(node.raw_default, context));
    }

    if (node.generated) {
      output.push('GENERATED ALWAYS AS');
      output.push(`(${node.generated})`);
      output.push('STORED');
    }

    if (node.is_not_null) {
      output.push('NOT NULL');
    }

    return output.join(' ');
  }

  Constraint(node: t.Constraint, context: DeparserContext): string {
    const output = this.constraintParts(node, context).parts;

    if (context.isPretty() && node.contype === 'CONSTR_FOREIGN') {
      let result = '';
      for (let i = 0; i < output.length; i++) {
        if (output[i].startsWith('\n')) {
          result += output[i];
        } else {
          if (i > 0 && !output[i-1].startsWith('\n')) {
            result += ' ';
          }
          result += output[i];
        }
      }
      return result;
    }
    return output.join(' ');
  }

  // actionsStart is the index in parts of the first ON UPDATE / ON DELETE clause of a foreign key.
  private constraintParts(node: t.Constraint, context: DeparserContext): { parts: string[]; actionsStart: number } {
    const output: string[] = [];
    let actionsStart = -1;

    // Handle constraint name if present
    if (node.conname && (node.contype === 'CONSTR_CHECK' || node.contype === 'CONSTR_UNIQUE' || node.contype === 'CONSTR_PRIMARY' || node.contype === 'CONSTR_FOREIGN' || node.contype === 'CONSTR_NOTNULL' || node.contype === 'CONSTR_EXCLUSION')) {
      output.push('CONSTRAINT');
      output.push(QuoteUtils.quoteIdentifier(node.conname));
    }

    switch (node.contype) {
    case 'CONSTR_NULL':
      output.push('NULL');
      break;
    case 'CONSTR_NOTNULL':
      output.push('NOT NULL');
      if (node.keys && node.keys.length > 0 && !context.isColumnConstraint) {
        const keyList = ListUtils.unwrapList(node.keys)
          .map(key => this.visit(key, context))
          .join(', ');
        output.push(keyList);
      }
      if (node.is_no_inherit) {
        output.push('NO INHERIT');
      }
      if (node.skip_validation) {
        output.push('NOT VALID');
      }
      break;
    case 'CONSTR_DEFAULT':
      output.push('DEFAULT');
      if (node.raw_expr) {
        const defaultExpr = this.visit(node.raw_expr, context);
        output.push(this.needsBExprParens(node.raw_expr) ? `(${defaultExpr})` : defaultExpr);
      }
      break;
    case 'CONSTR_CHECK':
      if (context.isPretty() && !context.isColumnConstraint) {
        output.push('\n' + context.indent('CHECK'));
      } else {
        output.push('CHECK');
      }
      if (node.raw_expr) {
        if (context.isPretty()) {
          const checkExpr = this.visit(node.raw_expr, context);
          if (checkExpr.includes('\n')) {
            output.push('(\n' + context.indent(checkExpr) + '\n)');
          } else {
            output.push(`(${checkExpr})`);
          }
        } else {
          output.push(context.parens(this.visit(node.raw_expr, context)));
        }
      }
      // PG18: constraints are enforced unless explicitly NOT ENFORCED
      // (libpg-query omits false booleans, so undefined means not enforced)
      if (node.is_enforced !== true && !context.isDomainConstraint) {
        output.push('NOT ENFORCED');
      } else if (node.skip_validation) {
        // NOT ENFORCED implies NOT VALID, so only emit NOT VALID when enforced
        output.push('NOT VALID');
      }
      // Handle NO INHERIT for check constraints - only for table constraints, not domain constraints
      if (node.is_no_inherit && !context.isDomainConstraint) {
        output.push('NO INHERIT');
      }
      break;
    case 'CONSTR_GENERATED':
      output.push('GENERATED');
      output.push(keywordFor(node.generated_when, { a: 'ALWAYS' }, 'generated column kind'));
      output.push('AS');
      if (node.raw_expr) {
        output.push(context.parens(this.visit(node.raw_expr, context)));
      }
      output.push(keywordFor(node.generated_kind || 's', generatedKindKeywords, 'generated column storage'));
      break;
    case 'CONSTR_IDENTITY':
      output.push('GENERATED');
      output.push(keywordFor(node.generated_when, identityWhenKeywords, 'identity kind'));
      output.push('AS IDENTITY');
      if (node.options && node.options.length > 0) {
        const optionStrs = ListUtils.unwrapList(node.options)
          .map(option => {
            if (option.DefElem) {
              const defElem = option.DefElem;
              validateOptionName(defElem.defname, sequenceOptionNames);
              if (defElem.defname === 'sequence_name') {
                if (defElem.arg && defElem.arg.List) {
                  const nameList = ListUtils.unwrapList(defElem.arg)
                    .map(item => this.visit(item, context))
                    .join('.');
                  return `SEQUENCE NAME ${nameList}`;
                }
                return 'SEQUENCE NAME';
              } else if (defElem.defname === 'start') {
                const argValue = defElem.arg ? this.visit(defElem.arg, context) : '';
                return `START WITH ${argValue}`;
              } else if (defElem.defname === 'increment') {
                const argValue = defElem.arg ? this.visit(defElem.arg, context) : '';
                return `INCREMENT BY ${argValue}`;
              } else if (defElem.defname === 'minvalue') {
                if (defElem.arg) {
                  const argValue = this.visit(defElem.arg, context);
                  return `MINVALUE ${argValue}`;
                } else {
                  return 'NO MINVALUE';
                }
              } else if (defElem.defname === 'maxvalue') {
                if (defElem.arg) {
                  const argValue = this.visit(defElem.arg, context);
                  return `MAXVALUE ${argValue}`;
                } else {
                  return 'NO MAXVALUE';
                }
              } else if (defElem.defname === 'cache') {
                const argValue = defElem.arg ? this.visit(defElem.arg, context) : '';
                return `CACHE ${argValue}`;
              } else if (defElem.defname === 'cycle') {
                const argValue = defElem.arg ? this.visit(defElem.arg, context) : '';
                return argValue === 'true' ? 'CYCLE' : 'NO CYCLE';
              } else if (defElem.defname === 'logged' || defElem.defname === 'unlogged') {
                return defElem.defname === 'logged' ? 'LOGGED' : 'UNLOGGED';
              }
              const argValue = defElem.arg ? this.visit(defElem.arg, context) : '';
              // deparser-quoting-allow -- Identity sequence option names are grammar keywords.
              return `${defElem.defname.toUpperCase()} ${argValue}`;
            }
            return this.visit(option, context);
          });
        if (context.isPretty()) {
          const indentedOptions = optionStrs.map(option => context.indent(option));
          output.push('(\n' + indentedOptions.join('\n') + '\n)');
        } else {
          output.push(`(${optionStrs.join(' ')})`);
        }
      }
      break;
    case 'CONSTR_PRIMARY':
      output.push('PRIMARY KEY');
      if (node.keys && node.keys.length > 0) {
        const keyItems = ListUtils.unwrapList(node.keys)
          .map(key => this.visit(key, context));
        if (node.without_overlaps) {
          keyItems[keyItems.length - 1] += ' WITHOUT OVERLAPS';
        }
        output.push(`(${keyItems.join(', ')})`);
      }
      this.appendIndexConstraintOptions(node, output, context);
      break;
    case 'CONSTR_UNIQUE':
      if (context.isPretty() && !context.isColumnConstraint) {
        output.push('\n' + context.indent('UNIQUE'));
      } else {
        output.push('UNIQUE');
      }
      if (node.nulls_not_distinct) {
        output.push('NULLS NOT DISTINCT');
      }
      if (node.keys && node.keys.length > 0) {
        const keyItems = ListUtils.unwrapList(node.keys)
          .map(key => this.visit(key, context));
        if (node.without_overlaps) {
          keyItems[keyItems.length - 1] += ' WITHOUT OVERLAPS';
        }
        output.push(`(${keyItems.join(', ')})`);
      }
      this.appendIndexConstraintOptions(node, output, context);
      break;
    case 'CONSTR_FOREIGN':
      // Only add "FOREIGN KEY" for table-level constraints, not column-level constraints
      if (!context.isColumnConstraint) {
        if (context.isPretty()) {
          output.push('\n' + context.indent('FOREIGN KEY'));
          if (node.fk_attrs && node.fk_attrs.length > 0) {
            output.push(`(${this.deparseKeyAttrs(node.fk_attrs, node.fk_with_period, context)})`);
          }
          output.push('\n' + context.indent('REFERENCES'));
        } else {
          output.push('FOREIGN KEY');
          if (node.fk_attrs && node.fk_attrs.length > 0) {
            output.push(`(${this.deparseKeyAttrs(node.fk_attrs, node.fk_with_period, context)})`);
          }
          output.push('REFERENCES');
        }
      } else {
        output.push('REFERENCES');
      }
      if (node.pktable) {
        if (context.isPretty() && !context.isColumnConstraint) {
          const lastIndex = output.length - 1;
          if (lastIndex >= 0 && output[lastIndex].includes('REFERENCES')) {
            output[lastIndex] += ' ' + this.RangeVar(node.pktable, context);
          } else {
            output.push(this.RangeVar(node.pktable, context));
          }
        } else {
          output.push(this.RangeVar(node.pktable, context));
        }
      }
      if (node.pk_attrs && node.pk_attrs.length > 0) {
        const pkAttrs = this.deparseKeyAttrs(node.pk_attrs, node.pk_with_period, context);
        if (context.isPretty() && !context.isColumnConstraint) {
          const lastIndex = output.length - 1;
          if (lastIndex >= 0) {
            output[lastIndex] += ` (${pkAttrs})`;
          } else {
            output.push(`(${pkAttrs})`);
          }
        } else {
          output.push(`(${pkAttrs})`);
        }
      }
      const matchClause = keywordFor(node.fk_matchtype || 's', foreignKeyMatchKeywords, 'foreign key match type');
      if (matchClause) {
        if (context.isPretty() && !context.isColumnConstraint) {
          output.push('\n' + context.indent(matchClause));
        } else {
          output.push(matchClause);
        }
      }
      actionsStart = output.length;
      const updateAction = keywordFor(node.fk_upd_action || 'a', foreignKeyActionKeywords, 'foreign key action');
      if (updateAction) {
        const updateClause = `ON UPDATE ${updateAction}`;
        output.push(context.isPretty() ? '\n' + context.indent(updateClause) : updateClause);
      }
      const deleteAction = keywordFor(node.fk_del_action || 'a', foreignKeyActionKeywords, 'foreign key action');
      if (deleteAction) {
        let deleteClause = `ON DELETE ${deleteAction}`;
        if ((node.fk_del_action === 'n' || node.fk_del_action === 'd') && node.fk_del_set_cols && node.fk_del_set_cols.length > 0) {
          const setColumns = ListUtils.unwrapList(node.fk_del_set_cols)
            .map(column => QuoteUtils.quoteIdentifier(nameOf(column)))
            .join(', ');
          deleteClause += ` (${setColumns})`;
        }
        output.push(context.isPretty() ? '\n' + context.indent(deleteClause) : deleteClause);
      }
      // PG18: constraints are enforced unless explicitly NOT ENFORCED
      // (libpg-query omits false booleans, so undefined means not enforced)
      if (node.is_enforced !== true && !context.isDomainConstraint) {
        if (context.isPretty() && !context.isColumnConstraint) {
          output.push('\n' + context.indent('NOT ENFORCED'));
        } else {
          output.push('NOT ENFORCED');
        }
      } else if (node.skip_validation && !context.isDomainConstraint) {
        // NOT ENFORCED implies NOT VALID, so only emit NOT VALID when enforced
        if (context.isPretty() && !context.isColumnConstraint) {
          output.push('\n' + context.indent('NOT VALID'));
        } else {
          output.push('NOT VALID');
        }
      }
      break;
    case 'CONSTR_ATTR_DEFERRABLE':
      output.push('DEFERRABLE');
      break;
    case 'CONSTR_ATTR_NOT_DEFERRABLE':
      output.push('NOT DEFERRABLE');
      break;
    case 'CONSTR_ATTR_DEFERRED':
      output.push('INITIALLY DEFERRED');
      break;
    case 'CONSTR_ATTR_IMMEDIATE':
      output.push('INITIALLY IMMEDIATE');
      break;
    case 'CONSTR_ATTR_ENFORCED':
      output.push('ENFORCED');
      break;
    case 'CONSTR_ATTR_NOT_ENFORCED':
      output.push('NOT ENFORCED');
      break;
    case 'CONSTR_EXCLUSION':
      output.push('EXCLUDE');
      if (node.access_method) {
        output.push('USING');
        output.push(QuoteUtils.quoteIdentifier(node.access_method));
      }
      if (node.exclusions && node.exclusions.length > 0) {
        const exclusionElements = ListUtils.unwrapList(node.exclusions).map(elem => {
          if (this.getNodeType(elem) === 'List') {
            const elemList = ListUtils.unwrapList(elem);
            if (elemList.length >= 2) {
              const column = this.visit(elemList[0], context);
              const operatorNode = elemList[1];
              let operator = '';
              if (this.getNodeType(operatorNode) === 'List') {
                const operatorList = ListUtils.unwrapList(operatorNode);
                operator = this.deparseOperatorName(operatorList, context);
              } else if (operatorNode.String) {
                operator = this.deparseOperatorName([operatorNode], context);
              } else {
                operator = this.visit(operatorNode, context);
              }
              return `${column} WITH ${operator}`;
            }
          }
          return this.visit(elem, context);
        });
        output.push(`(${exclusionElements.join(', ')})`);
      }
      this.appendIndexConstraintOptions(node, output, context);
      if (node.where_clause) {
        output.push('WHERE');
        output.push(context.parens(this.visit(node.where_clause as any, context)));
      }
      break;
    }

    // Handle deferrable constraints for all constraint types that support it
    if (node.contype === 'CONSTR_PRIMARY' || node.contype === 'CONSTR_UNIQUE' || node.contype === 'CONSTR_FOREIGN' || node.contype === 'CONSTR_EXCLUSION') {
      if (node.deferrable) {
        if (context.isPretty() && node.contype === 'CONSTR_FOREIGN') {
          output.push('\n' + context.indent('DEFERRABLE'));
          if (node.initdeferred === true) {
            output.push('\n' + context.indent('INITIALLY DEFERRED'));
          } else if (node.initdeferred === false) {
            output.push('\n' + context.indent('INITIALLY IMMEDIATE'));
          }
        } else {
          output.push('DEFERRABLE');
          if (node.initdeferred === true) {
            output.push('INITIALLY DEFERRED');
          } else if (node.initdeferred === false) {
            output.push('INITIALLY IMMEDIATE');
          }
        }
      } else if (node.deferrable === false) {
        if (context.isPretty() && node.contype === 'CONSTR_FOREIGN') {
          output.push('\n' + context.indent('NOT DEFERRABLE'));
        } else {
          output.push('NOT DEFERRABLE');
        }
      } else if (node.initdeferred) {
        output.push('INITIALLY DEFERRED');
      }
    }

    return { parts: output, actionsStart };
  }

  // A column-level UNIQUE with nothing after the keyword.
  private isBareUniqueConstraint(node: Node): boolean {
    const constraint = (node as { Constraint?: t.Constraint }).Constraint;
    return constraint?.contype === 'CONSTR_UNIQUE'
      && !constraint.conname
      && !constraint.nulls_not_distinct
      && !constraint.keys?.length
      && !constraint.indexname
      && !constraint.including?.length
      && !constraint.options?.length
      && !constraint.indexspace
      && constraint.deferrable === undefined
      && !constraint.initdeferred;
  }

  // A column-level REFERENCES t (cols) ON DELETE CASCADE with no MATCH, ON UPDATE or DEFERRABLE clause.
  private isCascadingColumnReference(node: Node): node is { Constraint: t.Constraint } {
    const constraint = (node as { Constraint?: t.Constraint }).Constraint;
    return constraint?.contype === 'CONSTR_FOREIGN'
      && !!constraint.pk_attrs?.length
      && (constraint.fk_matchtype || 's') === 's'
      && (constraint.fk_upd_action || 'a') === 'a'
      && constraint.fk_del_action === 'c'
      && constraint.deferrable === undefined;
  }

  private appendIndexConstraintOptions(node: t.Constraint, output: string[], context: DeparserContext): void {
    if (node.indexname) {
      output.push('USING INDEX', QuoteUtils.quoteIdentifier(node.indexname));
      return;
    }
    if (node.including?.length) {
      const cols = ListUtils.unwrapList(node.including).map(col => this.visit(col, context));
      output.push('INCLUDE', context.parens(cols.join(', ')));
    }
    if (node.options?.length) {
      output.push('WITH', this.deparseRelOptions(node.options, context));
    }
    if (node.indexspace) {
      output.push('USING INDEX TABLESPACE', QuoteUtils.quoteIdentifier(node.indexspace));
    }
  }

  private formatIdentityColumnOptions(def: Node, context: DeparserContext): string {
    const seqContext = context.spawn('AlterSeqStmt');
    return ListUtils.unwrapList(def).map(item => {
      const el = item.DefElem;
      if (!el) return this.visit(item, context);
      if (el.defname === 'generated') {
        const ival = el.arg?.Integer?.ival ?? 0;
        return ival === 97 ? 'SET GENERATED ALWAYS' : 'SET GENERATED BY DEFAULT';
      }
      if (el.defname === 'restart') {
        return el.arg ? `RESTART WITH ${this.visit(el.arg, context)}` : 'RESTART';
      }
      return `SET ${this.visit(item, seqContext)}`;
    }).join(' ');
  }

  // b_expr (used by DEFAULT) excludes IN/LIKE/BETWEEN and boolean operators.
  private needsBExprParens(node: Node): boolean {
    const nodeType = this.getNodeType(node);
    if (nodeType === 'BoolExpr') return true;
    if (nodeType === 'A_Expr') {
      const kind = this.getNodeData(node).kind;
      return kind !== 'AEXPR_OP' && kind !== 'AEXPR_DISTINCT' && kind !== 'AEXPR_NOT_DISTINCT';
    }
    return false;
  }

  ViewStmt(node: t.ViewStmt, context: DeparserContext): string {
    const output: string[] = [];

    output.push('CREATE');

    if (node.replace) {
      output.push('OR REPLACE');
    }

    const persistence = persistenceKeyword(node.view);
    if (persistence) {
      output.push(persistence);
    }

    output.push('VIEW');

    if (node.view) {
      output.push(this.RangeVar(node.view, context));
    }

    if (node.aliases && node.aliases.length > 0) {
      const aliasStrs = ListUtils.unwrapList(node.aliases).map(alias => this.visit(alias, context));
      output.push(context.parens(aliasStrs.join(', ')));
    }

    if (node.options && node.options.length > 0) {
      const viewContext = context.spawn('ViewStmt');
      const optionStrs = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, viewContext));
      output.push(`WITH (${optionStrs.join(', ')})`);
    }

    output.push('AS');

    if (node.query) {
      output.push(this.visit(node.query, context));
    }

    if (node.withCheckOption) {
      switch (node.withCheckOption) {
      case 'CASCADED_CHECK_OPTION':
        output.push('WITH CASCADED CHECK OPTION');
        break;
      case 'LOCAL_CHECK_OPTION':
        output.push('WITH LOCAL CHECK OPTION');
        break;
      }
    }

    return output.join(' ');
  }

  IndexStmt(node: t.IndexStmt, context: DeparserContext): string {
    const output: string[] = [];

    output.push('CREATE');

    if (node.unique) {
      output.push('UNIQUE');
    }

    output.push('INDEX');

    if (node.concurrent) {
      output.push('CONCURRENTLY');
    }

    if (node.if_not_exists) {
      output.push('IF NOT EXISTS');
    }

    if (node.idxname) {
      output.push(QuoteUtils.quoteIdentifier(node.idxname));
    }

    output.push('ON');

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }

    if (node.accessMethod && node.accessMethod !== 'btree') {
      output.push('USING');
      output.push(QuoteUtils.quoteIdentifier(node.accessMethod));
    }

    if (node.indexParams && node.indexParams.length > 0) {
      const paramStrs = ListUtils.unwrapList(node.indexParams).map(param => this.visit(param, context));
      output.push(context.parens(paramStrs.join(', ')));
    }

    if (node.indexIncludingParams && node.indexIncludingParams.length > 0) {
      const includeStrs = ListUtils.unwrapList(node.indexIncludingParams).map(param => this.visit(param, context));
      output.push('INCLUDE');
      output.push(context.parens(includeStrs.join(', ')));
    }

    if (node.nulls_not_distinct) {
      output.push('NULLS NOT DISTINCT');
    }

    if (node.options && node.options.length > 0) {
      const indexContext = context.spawn('IndexStmt');
      const optionStrs = ListUtils.unwrapList(node.options).map(option => this.visit(option, indexContext));
      output.push('WITH');
      output.push(context.parens(optionStrs.join(', ')));
    }

    if (node.tableSpace) {
      output.push('TABLESPACE');
      output.push(QuoteUtils.quoteIdentifier(node.tableSpace));
    }

    if (node.whereClause) {
      output.push('WHERE');
      output.push(this.visit(node.whereClause, context));
    }

    return output.join(' ');
  }

  IndexElem(node: t.IndexElem, context: DeparserContext): string {
    const output: string[] = [];

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    } else if (node.expr) {
      output.push(context.parens(this.visit(node.expr, context)));
    }

    if (node.collation && node.collation.length > 0) {
      const collationStrs = ListUtils.unwrapList(node.collation).map(coll => this.visit(coll, context));
      output.push('COLLATE');
      output.push(collationStrs.join('.'));
    }

    if (node.opclass && node.opclass.length > 0) {
      const opclassStrs = ListUtils.unwrapList(node.opclass).map(op => this.visit(op, context));
      let opclassStr = opclassStrs.join('.');

      // Handle operator class parameters (opclassopts)
      if (node.opclassopts && node.opclassopts.length > 0) {
        const opclassOpts = ListUtils.unwrapList(node.opclassopts).map(opt => {
          if (opt.DefElem && opt.DefElem.arg && this.getNodeType(opt.DefElem.arg) === 'String') {
            const stringData = this.getNodeData(opt.DefElem.arg);
            return `${QuoteUtils.quoteIdentifierAfterDot(opt.DefElem.defname)}=${QuoteUtils.escape(stringData.sval)}`;
          }
          return this.visit(opt, context.spawn('IndexElem'));
        });
        opclassStr += `(${opclassOpts.join(', ')})`;
      }

      output.push(opclassStr);
    }

    if (node.ordering) {
      switch (node.ordering) {
      case 'SORTBY_ASC':
        output.push('ASC');
        break;
      case 'SORTBY_DESC':
        output.push('DESC');
        break;
      }
    }

    if (node.nulls_ordering) {
      switch (node.nulls_ordering) {
      case 'SORTBY_NULLS_FIRST':
        output.push('NULLS FIRST');
        break;
      case 'SORTBY_NULLS_LAST':
        output.push('NULLS LAST');
        break;
      }
    }

    return output.join(' ');
  }

  PartitionElem(node: t.PartitionElem, context: DeparserContext): string {
    const output: string[] = [];

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    } else if (node.expr) {
      output.push(context.parens(this.visit(node.expr, context)));
    }

    if (node.collation && node.collation.length > 0) {
      const collationStrs = ListUtils.unwrapList(node.collation).map(coll => this.visit(coll, context));
      output.push('COLLATE');
      output.push(collationStrs.join('.'));
    }

    if (node.opclass && node.opclass.length > 0) {
      const opclassStrs = ListUtils.unwrapList(node.opclass).map(op => this.visit(op, context));
      output.push(opclassStrs.join('.'));
    }

    return output.join(' ');
  }

  private partitionBound(bound: t.PartitionBoundSpec, context: DeparserContext): string {
    if (bound.is_default) {
      return 'DEFAULT';
    }
    const values = (datums: t.Node[] | undefined): string =>
      `(${ListUtils.unwrapList(datums).map(datum => this.visit(datum, context)).join(', ')})`;
    switch (bound.strategy) {
    case 'l':
      return `FOR VALUES IN ${values(bound.listdatums)}`;
    case 'r':
      return `FOR VALUES FROM ${values(bound.lowerdatums)} TO ${values(bound.upperdatums)}`;
    case 'h':
      return `FOR VALUES WITH (MODULUS ${bound.modulus ?? 0}, REMAINDER ${bound.remainder ?? 0})`;
    default:
      throw new Error('Invalid partition bound strategy');
    }
  }

  PartitionCmd(node: t.PartitionCmd, context: DeparserContext): string {
    const output: string[] = [];

    if (node.name) {
      output.push(this.RangeVar(node.name, context));
    }

    if (node.concurrent) {
      output.push('CONCURRENTLY');
    }

    if (node.bound) {
      output.push(this.partitionBound(node.bound, context));
    }

    return output.join(' ');
  }

  TruncateStmt(node: t.TruncateStmt, context: DeparserContext): string {
    const output: string[] = ['TRUNCATE'];

    if (node.relations && node.relations.length > 0) {
      const relations = node.relations
        .map((relation: any) => this.visit(relation, context))
        .join(', ');
      output.push(relations);
    }

    if (node.restart_seqs) {
      output.push('RESTART IDENTITY');
    }

    if (node.behavior === 'DROP_CASCADE') {
      output.push('CASCADE');
    }

    return output.join(' ');
  }

  AlterTableStmt(node: t.AlterTableStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER'];

    const alterable: t.ObjectType[] = [
      'OBJECT_TABLE', 'OBJECT_INDEX', 'OBJECT_SEQUENCE', 'OBJECT_VIEW',
      'OBJECT_MATVIEW', 'OBJECT_FOREIGN_TABLE', 'OBJECT_TYPE',
    ];
    output.push(alterable.includes(node.objtype) ? this.getObjectTypeKeyword(node.objtype) : 'TABLE');

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    const alterContext = context.spawn('AlterTableStmt', { objtype: node.objtype });

    if (node.relation) {
      const relationStr = this.RangeVar(node.relation, alterContext);
      output.push(relationStr);
    }

    if (node.cmds && node.cmds.length > 0) {
      const commands = ListUtils.unwrapList(node.cmds);
      if (context.isPretty()) {
        const commandsStr = commands
          .map(cmd => {
            const cmdStr = this.visit(cmd, alterContext);
            return context.newline() + context.indent(cmdStr);
          })
          .join(',');
        output.push(commandsStr);
      } else {
        const commandsStr = commands
          .map(cmd => this.visit(cmd, alterContext))
          .join(', ');
        output.push(commandsStr);
      }
    }

    return output.join(' ');
  }

  AlterTableCmd(node: t.AlterTableCmd, context: DeparserContext): string {
    const output: string[] = [];

    if (node.subtype) {
      switch (node.subtype) {
      case 'AT_AddColumn':
        if (context.objtype === 'OBJECT_TYPE') {
          output.push('ADD ATTRIBUTE');
        } else {
          output.push('ADD COLUMN');
        }
        if (node.missing_ok) {
          output.push('IF NOT EXISTS');
        }
        if (node.def) {
          const colDefData = this.getNodeData(node.def);
            
          if (context.isPretty()) {
            const parts: string[] = [];
            const indentedParts: string[] = [];
              
            if (colDefData.colname) {
              parts.push(colDefData.typeName
                ? QuoteUtils.quoteIdentifierBeforeType(colDefData.colname)
                : QuoteUtils.quoteIdentifier(colDefData.colname));
            }

            if (colDefData.typeName) {
              parts.push(this.TypeName(colDefData.typeName, context));
            }

            if (colDefData.is_not_null) {
              indentedParts.push('NOT NULL');
            }

            if (colDefData.collClause) {
              indentedParts.push(this.CollateClause(colDefData.collClause, context));
            }

            if (colDefData.constraints) {
              const constraints = ListUtils.unwrapList(colDefData.constraints);
              constraints.forEach(constraint => {
                const columnConstraintContext = context.spawn('ColumnDef', { isColumnConstraint: true });
                if (this.isCascadingColumnReference(constraint)) {
                  // REFERENCES on one line, ON DELETE CASCADE and what follows on the next
                  const { parts, actionsStart } = this.constraintParts(constraint.Constraint, columnConstraintContext);
                  indentedParts.push(parts.slice(0, actionsStart).join(' '));
                  indentedParts.push(['ON DELETE CASCADE', ...parts.slice(actionsStart + 1)].join(' '));
                } else if (this.isBareUniqueConstraint(constraint) && colDefData.raw_default) {
                  const defaultStr = 'DEFAULT ' + this.visit(colDefData.raw_default, context);
                  indentedParts.push('UNIQUE ' + defaultStr);
                } else {
                  indentedParts.push(this.visit(constraint, columnConstraintContext));
                }
              });
            }

            if (colDefData.raw_default && !colDefData.constraints?.some((c: Node) => this.isBareUniqueConstraint(c))) {
              const defaultStr = 'DEFAULT ' + this.visit(colDefData.raw_default, context);
              indentedParts.push(defaultStr);
            }

            if (colDefData.fdwoptions && colDefData.fdwoptions.length > 0) {
              indentedParts.push('OPTIONS');
              const columnContext = context.spawn('ColumnDef');
              const options = ListUtils.unwrapList(colDefData.fdwoptions).map(opt => this.visit(opt, columnContext));
              indentedParts.push(`(${options.join(', ')})`);
            }

            let result = parts.join(' ');
            if (indentedParts.length > 0) {
              const indentedStr = indentedParts.map(part => context.indent(part)).join(context.newline());
              result += context.newline() + indentedStr;
            }
              
            output.push(result);
          } else {
            const parts: string[] = [];

            if (colDefData.colname) {
              parts.push(colDefData.typeName
                ? QuoteUtils.quoteIdentifierBeforeType(colDefData.colname)
                : QuoteUtils.quoteIdentifier(colDefData.colname));
            }

            if (colDefData.typeName) {
              parts.push(this.TypeName(colDefData.typeName, context));
            }

            if (colDefData.collClause) {
              parts.push(this.CollateClause(colDefData.collClause, context));
            }

            if (colDefData.fdwoptions && colDefData.fdwoptions.length > 0) {
              parts.push('OPTIONS');
              const columnContext = context.spawn('ColumnDef');
              const options = ListUtils.unwrapList(colDefData.fdwoptions).map(opt => this.visit(opt, columnContext));
              parts.push(`(${options.join(', ')})`);
            }

            if (colDefData.constraints) {
              const constraints = ListUtils.unwrapList(colDefData.constraints);
              const constraintStrs = constraints.map(constraint => {
                const columnConstraintContext = context.spawn('ColumnDef', { isColumnConstraint: true });
                return this.visit(constraint, columnConstraintContext);
              });
              parts.push(...constraintStrs);
            }

            if (colDefData.raw_default) {
              parts.push('DEFAULT');
              parts.push(this.visit(colDefData.raw_default, context));
            }

            if (colDefData.is_not_null) {
              parts.push('NOT NULL');
            }

            output.push(parts.join(' '));
          }
        }
        if (node.behavior === 'DROP_CASCADE') {
          output.push('CASCADE');
        }
        break;
      case 'AT_DropColumn':
        if (node.missing_ok) {
          if (context.objtype === 'OBJECT_TYPE') {
            output.push('DROP ATTRIBUTE IF EXISTS');
          } else {
            output.push('DROP COLUMN IF EXISTS');
          }
        } else {
          if (context.objtype === 'OBJECT_TYPE') {
            output.push('DROP ATTRIBUTE');
          } else {
            output.push('DROP COLUMN');
          }
        }
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        if (node.behavior === 'DROP_CASCADE') {
          output.push('CASCADE');
        } else if (node.behavior === 'DROP_RESTRICT') {
          output.push('RESTRICT');
        }
        break;
      case 'AT_AlterColumnType':
        if (context.objtype === 'OBJECT_TYPE') {
          output.push('ALTER ATTRIBUTE');
        } else {
          output.push('ALTER COLUMN');
        }
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('TYPE');
        if (node.def) {
          const nodeData = this.getNodeData(node.def);
          if (nodeData && nodeData.typeName) {
            output.push(this.TypeName(nodeData.typeName, context));
            if (nodeData.collClause) {
              output.push(this.CollateClause(nodeData.collClause, context));
            }
            // Handle USING clause (stored in raw_default for ALTER COLUMN TYPE)
            if (nodeData.raw_default) {
              output.push('USING');
              output.push(this.visit(nodeData.raw_default, context));
            }
          } else {
            // Fallback to original behavior
            const typeDef = this.visit(node.def, context);
            output.push(typeDef);
          }
        }
        // Handle CASCADE/RESTRICT behavior for ALTER COLUMN TYPE operations
        if (node.behavior === 'DROP_CASCADE') {
          output.push('CASCADE');
        }
        break;
      case 'AT_SetTableSpace':
        output.push('SET TABLESPACE');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_AddConstraint':
        output.push('ADD');
        if (node.def) {
          const constraintDef = this.visit(node.def, context);
          output.push(constraintDef);
        }
        break;
      case 'AT_DropConstraint':
        if (node.missing_ok) {
          output.push('DROP CONSTRAINT IF EXISTS');
        } else {
          output.push('DROP CONSTRAINT');
        }
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        if (node.behavior === 'DROP_CASCADE') {
          output.push('CASCADE');
        } else if (node.behavior === 'DROP_RESTRICT') {
          output.push('RESTRICT');
        }
        break;
      case 'AT_SetRelOptions':
        output.push('SET');
        if (node.def) {
          const alterTableContext = context.spawn('AlterTableCmd');
          const options = ListUtils.unwrapList(node.def)
            .map(option => this.visit(option, alterTableContext))
            .join(', ');
          output.push(`(${options})`);
        } else {
          output.push('()');
        }
        break;
      case 'AT_ResetRelOptions':
        output.push('RESET');
        if (node.def) {
          const alterTableContext = context.spawn('AlterTableCmd');
          const options = ListUtils.unwrapList(node.def)
            .map(option => this.visit(option, alterTableContext))
            .join(', ');
          output.push(`(${options})`);
        } else {
          output.push('()');
        }
        break;
      case 'AT_ColumnDefault':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        if (node.def) {
          output.push('SET DEFAULT');
          output.push(this.visit(node.def, context));
        } else {
          output.push('DROP DEFAULT');
        }
        break;
      case 'AT_SetStorage':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('SET STORAGE');
        if (node.def) {
          const storageType = this.visit(node.def, context);
          output.push(storageType);
        }
        break;
      case 'AT_ClusterOn':
        output.push('CLUSTER ON');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_DropCluster':
        output.push('SET WITHOUT CLUSTER');
        break;
      case 'AT_ChangeOwner':
        output.push('OWNER TO');
        if (node.newowner) {
          output.push(this.RoleSpec(node.newowner, context));
        }
        break;
      case 'AT_AddInherit':
        output.push('INHERIT');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_DropInherit':
        output.push('NO INHERIT');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_SetNotNull':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('SET NOT NULL');
        break;
      case 'AT_DropNotNull':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('DROP NOT NULL');
        break;
      case 'AT_SetStatistics':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        } else if (node.num !== undefined && node.num !== null) {
          output.push(node.num.toString());
        }
        output.push('SET STATISTICS');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_SetOptions':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('SET');
        if (node.def) {
          const alterTableContext = context.spawn('AlterTableCmd');
          const options = ListUtils.unwrapList(node.def)
            .map(option => this.visit(option, alterTableContext))
            .join(', ');
          output.push(`(${options})`);
        } else {
          output.push('()');
        }
        break;
      case 'AT_ResetOptions':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('RESET');
        if (node.def) {
          const alterTableContext = context.spawn('AlterTableCmd');
          const options = ListUtils.unwrapList(node.def)
            .map(option => this.visit(option, alterTableContext))
            .join(', ');
          output.push(`(${options})`);
        } else {
          output.push('()');
        }
        break;
      case 'AT_SetCompression':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('SET COMPRESSION');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_ValidateConstraint':
        output.push('VALIDATE CONSTRAINT');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_EnableTrig':
        output.push('ENABLE TRIGGER');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_EnableAlwaysTrig':
        output.push('ENABLE ALWAYS TRIGGER');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_EnableReplicaTrig':
        output.push('ENABLE REPLICA TRIGGER');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_DisableTrig':
        output.push('DISABLE TRIGGER');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_EnableTrigAll':
        output.push('ENABLE TRIGGER ALL');
        break;
      case 'AT_DisableTrigAll':
        output.push('DISABLE TRIGGER ALL');
        break;
      case 'AT_EnableTrigUser':
        output.push('ENABLE TRIGGER USER');
        break;
      case 'AT_DisableTrigUser':
        output.push('DISABLE TRIGGER USER');
        break;
      case 'AT_EnableRule':
        output.push('ENABLE RULE');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_EnableAlwaysRule':
        output.push('ENABLE ALWAYS RULE');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_EnableReplicaRule':
        output.push('ENABLE REPLICA RULE');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_DisableRule':
        output.push('DISABLE RULE');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'AT_SetAccessMethod':
        output.push('SET ACCESS METHOD');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        } else {
          // Handle DEFAULT access method case
          output.push('DEFAULT');
        }
        break;
      case 'AT_EnableRowSecurity':
        output.push('ENABLE ROW LEVEL SECURITY');
        break;
      case 'AT_DisableRowSecurity':
        output.push('DISABLE ROW LEVEL SECURITY');
        break;
      case 'AT_ForceRowSecurity':
        output.push('FORCE ROW LEVEL SECURITY');
        break;
      case 'AT_NoForceRowSecurity':
        output.push('NO FORCE ROW LEVEL SECURITY');
        break;
      case 'AT_AttachPartition':
        output.push('ATTACH PARTITION');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_DetachPartition':
        output.push('DETACH PARTITION');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_DetachPartitionFinalize':
        output.push('DETACH PARTITION');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        output.push('FINALIZE');
        break;
      case 'AT_SetLogged':
        output.push('SET LOGGED');
        break;
      case 'AT_SetUnLogged':
        output.push('SET UNLOGGED');
        break;
      case 'AT_AddColumnToView':
        output.push('ADD COLUMN');
        if (node.def) {
          const columnDef = this.visit(node.def, context);
          output.push(columnDef);
        }
        break;
      case 'AT_CookedColumnDefault':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        if (node.def) {
          output.push('SET DEFAULT');
          output.push(this.visit(node.def, context));
        } else {
          output.push('DROP DEFAULT');
        }
        break;
      case 'AT_SetExpression':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('SET EXPRESSION');
        if (node.def) {
          output.push('AS');
          output.push(context.parens(this.visit(node.def, context)));
        }
        break;
      case 'AT_DropExpression':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('DROP EXPRESSION');
        if (node.missing_ok) {
          output.push('IF EXISTS');
        }
        break;
      case 'AT_AddIndex':
        output.push('ADD');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_ReAddIndex':
        output.push('ADD');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_ReAddConstraint':
        output.push('ADD');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_ReAddDomainConstraint':
        output.push('ADD');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_AlterConstraint':
        if (node.def && this.getNodeType(node.def) === 'ATAlterConstraint') {
          output.push(this.ATAlterConstraint(this.getNodeData(node.def) as t.ATAlterConstraint, context));
        } else {
          output.push('ALTER CONSTRAINT');
          if (node.def && this.getNodeType(node.def) === 'Constraint') {
            const constraintData = this.getNodeData(node.def) as any;
            if (constraintData.conname) {
              output.push(QuoteUtils.quoteIdentifier(constraintData.conname));
              if (constraintData.deferrable !== undefined) {
                output.push(constraintData.deferrable ? 'DEFERRABLE' : 'NOT DEFERRABLE');
              }
              if (constraintData.initdeferred !== undefined) {
                output.push(constraintData.initdeferred ? 'INITIALLY DEFERRED' : 'INITIALLY IMMEDIATE');
              }
            }
          } else if (node.name) {
            output.push(QuoteUtils.quoteIdentifier(node.name));
            if (node.def) {
              output.push(this.visit(node.def, context));
            }
          }
        }
        break;
      case 'AT_AddIndexConstraint':
        output.push('ADD');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_ReAddComment':
        output.push('COMMENT');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_AlterColumnGenericOptions':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('OPTIONS');
        if (node.def) {
          const alterColumnContext = context.spawn('AlterTableCmd', { alterColumnOptions: true });
          const options = ListUtils.unwrapList(node.def)
            .map(option => this.visit(option, alterColumnContext))
            .join(', ');
          output.push(`(${options})`);
        }
        break;
      case 'AT_DropOids':
        output.push('SET WITHOUT OIDS');
        break;
      case 'AT_ReplaceRelOptions':
        output.push('REPLACE');
        if (node.def && Array.isArray(node.def)) {
          const options = ListUtils.unwrapList(node.def)
            .map(option => this.visit(option, context))
            .join(', ');
          output.push(`(${options})`);
        } else {
          output.push('()');
        }
        break;
      case 'AT_AddOf':
        output.push('OF');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_DropOf':
        output.push('NOT OF');
        break;
      case 'AT_ReplicaIdentity':
        output.push('REPLICA IDENTITY');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_GenericOptions':
        output.push('OPTIONS');
        if (node.def) {
          const alterTableContext = context.spawn('AlterTableCmd', { alterTableOptions: true });
          const options = ListUtils.unwrapList(node.def)
            .map(option => this.visit(option, alterTableContext))
            .join(', ');
          output.push(`(${options})`);
        }
        break;
      case 'AT_AddIdentity':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('ADD');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_SetIdentity':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        if (node.def) {
          output.push(this.formatIdentityColumnOptions(node.def, context));
        }
        break;
      case 'AT_DropIdentity':
        output.push('ALTER COLUMN');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        output.push('DROP IDENTITY');
        if (node.missing_ok) {
          output.push('IF EXISTS');
        }
        break;
      case 'AT_ReAddStatistics':
        output.push('ADD');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      default:
        throw new Error(`Unsupported AlterTableCmd subtype: ${node.subtype}`);
      }
    }

    return output.join(' ');
  }

  ReplicaIdentityStmt(node: t.ReplicaIdentityStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.identity_type) {
      switch (node.identity_type) {
      case 'd':
      case 'REPLICA_IDENTITY_DEFAULT':
        output.push('DEFAULT');
        break;
      case 'f':
      case 'REPLICA_IDENTITY_FULL':
        output.push('FULL');
        break;
      case 'n':
      case 'REPLICA_IDENTITY_NOTHING':
        output.push('NOTHING');
        break;
      case 'i':
      case 'REPLICA_IDENTITY_INDEX':
        output.push('USING', 'INDEX');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      default:
        throw new Error(`Unsupported replica identity type: ${node.identity_type}`);
      }
    }

    return output.join(' ');
  }

  CreatePolicyStmt(node: t.CreatePolicyStmt, context: DeparserContext): string {
    const output: string[] = [];

    const initialParts = ['CREATE', 'POLICY'];
    if (node.policy_name) {
      initialParts.push(QuoteUtils.quoteIdentifier(node.policy_name));
    }

    output.push(initialParts.join(' '));

    // Add ON clause on new line in pretty mode
    if (node.table) {
      if (context.isPretty()) {
        output.push(context.newline() + context.indent(`ON ${this.RangeVar(node.table, context)}`));
      } else {
        output.push('ON');
        output.push(this.RangeVar(node.table, context));
      }
    }

    // Handle AS RESTRICTIVE/PERMISSIVE clause
    if (node.permissive === undefined) {
      if (context.isPretty()) {
        output.push(context.newline() + context.indent('AS RESTRICTIVE'));
      } else {
        output.push('AS', 'RESTRICTIVE');
      }
    } else if (node.permissive === true) {
      if (context.isPretty()) {
        output.push(context.newline() + context.indent('AS PERMISSIVE'));
      } else {
        output.push('AS', 'PERMISSIVE');
      }
    }

    if (node.cmd_name !== undefined) {
      const command = keywordValue(node.cmd_name, ['ALL', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'], 'policy command');
      if (context.isPretty()) {
        output.push(context.newline() + context.indent(`FOR ${command}`));
      } else {
        output.push('FOR', command);
      }
    }

    if (node.roles && node.roles.length > 0) {
      const roles = ListUtils.unwrapList(node.roles).map(role => this.visit(role, context));
      if (context.isPretty()) {
        output.push(context.newline() + context.indent(`TO ${roles.join(', ')}`));
      } else {
        output.push('TO');
        output.push(roles.join(', '));
      }
    }

    if (node.qual) {
      if (context.isPretty()) {
        const qualExpr = this.visit(node.qual, context);
        output.push(context.newline() + context.indent('USING ('));
        output.push(context.newline() + context.indent(context.indent(qualExpr)));
        output.push(context.newline() + context.indent(')'));
      } else {
        output.push('USING');
        output.push(`(${this.visit(node.qual, context)})`);
      }
    }

    if (node.with_check) {
      if (context.isPretty()) {
        const checkExpr = this.visit(node.with_check, context);
        output.push(context.newline() + context.indent('WITH CHECK ('));
        output.push(context.newline() + context.indent(context.indent(checkExpr)));
        output.push(context.newline() + context.indent(')'));
      } else {
        output.push('WITH CHECK');
        output.push(`(${this.visit(node.with_check, context)})`);
      }
    }

    return context.isPretty() ? output.join('') : output.join(' ');
  }

  AlterPolicyStmt(node: t.AlterPolicyStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'POLICY'];

    if (node.policy_name) {
      output.push(QuoteUtils.quoteIdentifier(node.policy_name));
    }

    if (node.table) {
      output.push('ON');
      output.push(this.RangeVar(node.table, context));
    }

    if (node.roles && node.roles.length > 0) {
      output.push('TO');
      const roles = ListUtils.unwrapList(node.roles).map(role => this.visit(role, context));
      output.push(roles.join(', '));
    }

    if (node.qual) {
      output.push('USING');
      output.push(`(${this.visit(node.qual, context)})`);
    }

    if (node.with_check) {
      output.push('WITH CHECK');
      output.push(`(${this.visit(node.with_check, context)})`);
    }

    return output.join(' ');
  }

  CreateStatsStmt(node: t.CreateStatsStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.if_not_exists) {
      output.push('IF', 'NOT', 'EXISTS');
    }

    output.push('STATISTICS');

    if (node.defnames && node.defnames.length > 0) {
      const names = ListUtils.unwrapList(node.defnames).map(name => this.visit(name, context));
      output.push(names.join('.'));
    }

    if (node.stat_types && node.stat_types.length > 0) {
      const types = ListUtils.unwrapList(node.stat_types).map(type => this.visit(type, context));
      output.push(`(${types.join(', ')})`);
    }

    output.push('ON');

    if (node.exprs && node.exprs.length > 0) {
      const exprs = ListUtils.unwrapList(node.exprs).map(expr => this.visit(expr, context));
      output.push(exprs.join(', '));
    }

    if (node.relations && node.relations.length > 0) {
      output.push('FROM');
      const relations = ListUtils.unwrapList(node.relations).map(rel => this.visit(rel, context));
      output.push(relations.join(', '));
    }

    return output.join(' ');
  }

  StatsElem(node: t.StatsElem, context: DeparserContext): string {
    if (node.name) {
      return QuoteUtils.quoteIdentifier(node.name);
    } else if (node.expr) {
      return `(${this.visit(node.expr, context)})`;
    }
    return '';
  }

  AlterStatsStmt(node: t.AlterStatsStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'STATISTICS'];

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    if (node.defnames && node.defnames.length > 0) {
      const names = ListUtils.unwrapList(node.defnames).map(name => this.visit(name, context));
      output.push(names.join('.'));
    }

    output.push('SET', 'STATISTICS');

    output.push(node.stxstattarget != null ? this.visit(node.stxstattarget, context) : 'DEFAULT');

    return output.join(' ');
  }

  ClusterStmt(node: t.ClusterStmt, context: DeparserContext): string {
    const output: string[] = ['CLUSTER'];

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));

      if (node.indexname) {
        output.push('USING', QuoteUtils.quoteIdentifier(node.indexname));
      }
    }

    if (node.params && node.params.length > 0) {
      const params = ListUtils.unwrapList(node.params).map(param => this.visit(param, context));
      output.push(`(${params.join(', ')})`);
    }

    return output.join(' ');
  }

  ReindexStmt(node: t.ReindexStmt, context: DeparserContext): string {
    const output: string[] = ['REINDEX'];

    if (node.params && node.params.length > 0) {
      const params = ListUtils.unwrapList(node.params).map(param => this.visit(param, context));
      output.push(`(${params.join(', ')})`);
    }

    if (node.kind) {
      switch (node.kind) {
      case 'REINDEX_OBJECT_INDEX':
        output.push('INDEX');
        break;
      case 'REINDEX_OBJECT_TABLE':
        output.push('TABLE');
        break;
      case 'REINDEX_OBJECT_SCHEMA':
        output.push('SCHEMA');
        break;
      case 'REINDEX_OBJECT_SYSTEM':
        output.push('SYSTEM');
        break;
      case 'REINDEX_OBJECT_DATABASE':
        output.push('DATABASE');
        break;
      default:
        throw new Error(`Unsupported ReindexStmt kind: ${node.kind}`);
      }
    }

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    }

    return output.join(' ');
  }

  CreateTrigStmt(node: t.CreateTrigStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.replace) {
      output.push('OR REPLACE');
    }

    if (node.isconstraint) {
      output.push('CONSTRAINT');
    }

    output.push('TRIGGER');

    if (node.trigname) {
      output.push(QuoteUtils.quoteIdentifier(node.trigname));
    }

    if (context.isPretty()) {
      const components: string[] = [];

      const timing: string[] = [];
      if (node.timing & 2) timing.push('BEFORE');
      else if (node.timing & 64) timing.push('INSTEAD OF');
      else timing.push('AFTER');

      const events: string[] = [];
      if (node.events & 4) events.push('INSERT');
      if (node.events & 8) events.push('DELETE');
      if (node.events & 16) {
        let updateStr = 'UPDATE';
        if (node.columns && node.columns.length > 0) {
          const columnNames = ListUtils.unwrapList(node.columns)
            .map(col => this.visit(col, context))
            .join(', ');
          updateStr += ' OF ' + columnNames;
        }
        events.push(updateStr);
      }
      if (node.events & 32) events.push('TRUNCATE');

      components.push(context.indent(timing.join(' ') + ' ' + events.join(' OR ')));

      if (node.relation) {
        components.push(context.indent('ON ' + this.RangeVar(node.relation, context)));
      }

      if (node.transitionRels && node.transitionRels.length > 0) {
        const transitionClauses = ListUtils.unwrapList(node.transitionRels)
          .map(rel => this.visit(rel, context))
          .join(' ');
        components.push(context.indent('REFERENCING ' + transitionClauses));
      }

      if (node.constrrel) {
        components.push(context.indent('FROM ' + this.RangeVar(node.constrrel, context)));
      }

      if (node.deferrable) {
        components.push(context.indent('DEFERRABLE'));
      }

      if (node.initdeferred) {
        components.push(context.indent('INITIALLY DEFERRED'));
      }

      if (node.row) {
        components.push(context.indent('FOR EACH ROW'));
      } else {
        components.push(context.indent('FOR EACH STATEMENT'));
      }

      if (node.whenClause) {
        const whenStr = 'WHEN (' + this.visit(node.whenClause, context) + ')';
        components.push(context.indent(whenStr));
      }

      let executeStr = 'EXECUTE';
      if (node.funcname && node.funcname.length > 0) {
        const funcName = ListUtils.unwrapList(node.funcname)
          .map(name => this.visit(name, context))
          .join('.');
        executeStr += ' FUNCTION ' + funcName;
      }

      if (node.args && node.args.length > 0) {
        const argContext = context.spawn('CreateTrigStmt', { isStringLiteral: true });
        const args = ListUtils.unwrapList(node.args)
          .map(arg => this.visit(arg, argContext))
          .join(', ');
        executeStr += '(' + args + ')';
      } else {
        executeStr += '()';
      }

      components.push(context.indent(executeStr));

      return output.join(' ') + context.newline() + components.join(context.newline());
    } else {
      const timing: string[] = [];
      if (node.timing & 2) timing.push('BEFORE');
      else if (node.timing & 64) timing.push('INSTEAD OF');
      else timing.push('AFTER');
      output.push(timing.join(' '));

      const events: string[] = [];
      if (node.events & 4) events.push('INSERT');
      if (node.events & 8) events.push('DELETE');
      if (node.events & 16) events.push('UPDATE');
      if (node.events & 32) events.push('TRUNCATE');
      output.push(events.join(' OR '));

      if (node.columns && node.columns.length > 0) {
        output.push('OF');
        const columnNames = ListUtils.unwrapList(node.columns)
          .map(col => this.visit(col, context))
          .join(', ');
        output.push(columnNames);
      }

      output.push('ON');
      if (node.relation) {
        output.push(this.RangeVar(node.relation, context));
      }

      if (node.constrrel) {
        output.push('FROM');
        output.push(this.RangeVar(node.constrrel, context));
      }

      if (node.deferrable) {
        output.push('DEFERRABLE');
      }

      if (node.initdeferred) {
        output.push('INITIALLY DEFERRED');
      }

      if (node.transitionRels && node.transitionRels.length > 0) {
        output.push('REFERENCING');
        const transitionClauses = ListUtils.unwrapList(node.transitionRels)
          .map(rel => this.visit(rel, context))
          .join(' ');
        output.push(transitionClauses);
      }

      if (node.row) {
        output.push('FOR EACH ROW');
      } else {
        output.push('FOR EACH STATEMENT');
      }

      if (node.whenClause) {
        output.push('WHEN');
        output.push('(');
        output.push(this.visit(node.whenClause, context));
        output.push(')');
      }

      output.push('EXECUTE');
      if (node.funcname && node.funcname.length > 0) {
        const funcName = ListUtils.unwrapList(node.funcname)
          .map(name => this.visit(name, context))
          .join('.');
        output.push('FUNCTION', funcName);
      }

      if (node.args && node.args.length > 0) {
        output.push('(');
        const argContext = context.spawn('CreateTrigStmt', { isStringLiteral: true });
        const args = ListUtils.unwrapList(node.args)
          .map(arg => this.visit(arg, argContext))
          .join(', ');
        output.push(args);
        output.push(')');
      } else {
        output.push('()');
      }

      return output.join(' ');
    }
  }

  TriggerTransition(node: t.TriggerTransition, context: DeparserContext): string {
    const output: string[] = [];

    if (node.isNew) {
      output.push('NEW TABLE AS');
    } else {
      output.push('OLD TABLE AS');
    }

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    }

    return output.join(' ');
  }

  AlterTableMoveAllStmt(node: t.AlterTableMoveAllStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER'];

    if (node.objtype === 'OBJECT_TABLE') {
      output.push('TABLE');
    } else if (node.objtype === 'OBJECT_INDEX') {
      output.push('INDEX');
    } else {
      output.push('TABLE');
    }

    output.push('ALL', 'IN', 'TABLESPACE');

    if (node.orig_tablespacename) {
      output.push(QuoteUtils.quoteIdentifier(node.orig_tablespacename));
    }

    output.push('SET', 'TABLESPACE');

    if (node.new_tablespacename) {
      output.push(QuoteUtils.quoteIdentifier(node.new_tablespacename));
    }

    if (node.nowait) {
      output.push('NOWAIT');
    }

    return output.join(' ');
  }

  CreateSeqStmt(node: t.CreateSeqStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    const persistence = persistenceKeyword(node.sequence);
    if (persistence) {
      output.push(persistence);
    }

    output.push('SEQUENCE');

    if (node.if_not_exists) {
      output.push('IF NOT EXISTS');
    }

    if (node.sequence) {
      const sequenceName: string[] = [];
      const seq = node.sequence as any;
      if (seq.schemaname) {
        sequenceName.push(QuoteUtils.quoteIdentifier(seq.schemaname));
      }
      if (seq.relname) {
        sequenceName.push(QuoteUtils.quoteIdentifier(seq.relname));
      }
      output.push(sequenceName.join('.'));
    }

    if (node.options && node.options.length > 0) {
      const seqContext = context.spawn('CreateSeqStmt');
      const optionStrs = ListUtils.unwrapList(node.options)
        .filter(option => option != null && this.getNodeType(option) !== 'undefined')
        .map(option => this.visit(option, seqContext))
        .filter(str => str !== '')
        .join(' ');
      if (optionStrs) {
        output.push(optionStrs);
      }
    }

    return output.join(' ');
  }

  AlterSeqStmt(node: t.AlterSeqStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'SEQUENCE'];

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    if (node.sequence) {
      const sequenceName: string[] = [];
      const seq = node.sequence as any;
      if (seq.schemaname) {
        sequenceName.push(QuoteUtils.quoteIdentifier(seq.schemaname));
      }
      if (seq.relname) {
        sequenceName.push(QuoteUtils.quoteIdentifier(seq.relname));
      }
      output.push(sequenceName.join('.'));
    }

    if (node.options && node.options.length > 0) {
      const seqContext = context.spawn('AlterSeqStmt');
      const optionStrs = ListUtils.unwrapList(node.options)
        .filter(option => option != null && this.getNodeType(option) !== 'undefined')
        .map(option => this.visit(option, seqContext))
        .filter(str => str && str.trim().length > 0)
        .join(' ');
      if (optionStrs) {
        output.push(optionStrs);
      }
    }

    if (node.for_identity) {
      output.push('FOR IDENTITY');
    }

    return output.join(' ');
  }

  CompositeTypeStmt(node: t.CompositeTypeStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'TYPE'];

    if (node.typevar) {
      const typeContext = context.spawn('CompositeTypeStmt');
      output.push(this.RangeVar(node.typevar, typeContext));
    }

    output.push('AS');

    if (node.coldeflist && node.coldeflist.length > 0) {
      const colDefs = ListUtils.unwrapList(node.coldeflist)
        .map(colDef => this.visit(colDef, context))
        .join(', ');
      output.push(`(${colDefs})`);
    } else {
      // Handle empty composite types - still need parentheses
      output.push('()');
    }

    return output.join(' ');
  }

  CreateTableAsStmt(node: t.CreateTableAsStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    const persistence = persistenceKeyword(node.into?.rel);
    if (persistence) {
      output.push(persistence);
    }
    output.push(node.objtype === 'OBJECT_MATVIEW' ? 'MATERIALIZED VIEW' : 'TABLE');

    if (node.if_not_exists) {
      output.push('IF NOT EXISTS');
    }

    if (node.into && node.into.rel) {
      output.push(this.RangeVar(node.into.rel, context));
    }

    if (node.into && node.into.colNames && node.into.colNames.length > 0) {
      output.push('(');
      const colNames = ListUtils.unwrapList(node.into.colNames)
        .map(col => this.visit(col, context))
        .join(', ');
      output.push(colNames);
      output.push(')');
    }

    if (node.into && node.into.accessMethod) {
      output.push('USING');
      output.push(QuoteUtils.quoteIdentifier(node.into.accessMethod));
    }

    if (node.into && node.into.options && node.into.options.length > 0) {
      output.push('WITH');
      const options = ListUtils.unwrapList(node.into.options)
        .map(option => this.visit(option, context.spawn('CreateStmt')))
        .join(', ');
      output.push(`(${options})`);
    }

    if (node.into && node.into.onCommit && node.into.onCommit !== 'ONCOMMIT_NOOP') {
      output.push('ON COMMIT');
      switch (node.into.onCommit) {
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

    if (node.into && node.into.tableSpaceName) {
      output.push('TABLESPACE', QuoteUtils.quoteIdentifier(node.into.tableSpaceName));
    }

    output.push('AS');

    if (node.query) {
      output.push(this.visit(node.query as any, context));
    }

    if (node.into && node.into.skipData) {
      output.push('WITH NO DATA');
    }

    return output.join(' ');
  }

  RefreshMatViewStmt(node: t.RefreshMatViewStmt, context: DeparserContext): string {
    const output: string[] = ['REFRESH', 'MATERIALIZED', 'VIEW'];

    if (node.concurrent) {
      output.push('CONCURRENTLY');
    }

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }

    if (node.skipData) {
      output.push('WITH NO DATA');
    }

    return output.join(' ');
  }

  RuleStmt(node: t.RuleStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.replace) {
      output.push('OR REPLACE');
    }

    output.push('RULE');

    if (node.rulename) {
      output.push(QuoteUtils.quoteIdentifier(node.rulename));
    }

    output.push('AS ON');

    if (node.event) {
      switch (node.event) {
      case 'CMD_SELECT':
        output.push('SELECT');
        break;
      case 'CMD_INSERT':
        output.push('INSERT');
        break;
      case 'CMD_UPDATE':
        output.push('UPDATE');
        break;
      case 'CMD_DELETE':
        output.push('DELETE');
        break;
      default:
        throw new Error('Invalid rule event');
      }
    }

    output.push('TO');

    if (node.relation) {
      // Handle relation node directly as RangeVar since it contains the RangeVar properties
      output.push(this.RangeVar(node.relation as any, context));
    }

    if (node.whereClause) {
      output.push('WHERE');
      output.push(this.visit(node.whereClause, context));
    }

    output.push('DO');

    if (node.instead) {
      output.push('INSTEAD');
    }

    if (node.actions && node.actions.length > 0) {
      if (node.actions.length === 1) {
        output.push(this.visit(node.actions[0], context));
      } else {
        output.push('(');
        const actionStrs = ListUtils.unwrapList(node.actions).map(action => this.visit(action, context));
        output.push(actionStrs.join('; '));
        output.push(')');
      }
    } else {
      output.push('NOTHING');
    }

    return output.join(' ');
  }

  TableLikeClause(node: t.TableLikeClause, context: DeparserContext): string {
    const output: string[] = ['LIKE'];

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }

    if (node.options && typeof node.options === 'number') {
      // Handle special case for INCLUDING ALL (all bits set)
      if (node.options === 2147483647 || node.options === 0x7FFFFFFF) {
        output.push('INCLUDING ALL');
      } else {
        const optionStrs: string[] = [];

        // Handle bitfield options for CREATE TABLE LIKE
        if (node.options & 0x01) optionStrs.push('INCLUDING COMMENTS');
        if (node.options & 0x04) optionStrs.push('INCLUDING CONSTRAINTS');
        if (node.options & 0x08) optionStrs.push('INCLUDING DEFAULTS');
        if (node.options & 0x10) optionStrs.push('INCLUDING GENERATED');
        if (node.options & 0x20) optionStrs.push('INCLUDING IDENTITY');
        if (node.options & 0x40) optionStrs.push('INCLUDING INDEXES');
        if (node.options & 0x80) optionStrs.push('INCLUDING STATISTICS');
        if (node.options & 0x100) optionStrs.push('INCLUDING STORAGE');

        if (optionStrs.length > 0) {
          output.push(optionStrs.join(' '));
        }
      }
    }

    return output.join(' ');
  }

  CreateForeignTableStmt(node: t.CreateForeignTableStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE FOREIGN TABLE'];

    if (node.base && node.base.relation) {
      const relationContext = context.spawn('CreateForeignTableStmt');
      // Handle relation node directly as RangeVar since it contains the RangeVar properties
      output.push(this.RangeVar(node.base.relation as any, relationContext));
    }

    if (node.base && node.base.tableElts) {
      const elementStrs = ListUtils.unwrapList(node.base.tableElts).map(el => this.visit(el, context));
      output.push(`(${elementStrs.join(', ')})`);
    } else if (!node.base?.partbound) {
      // Only add empty parentheses if this is not a partition table
      output.push('()');
    }

    if (node.base && node.base.inhRelations && node.base.inhRelations.length > 0) {
      if (node.base.partbound) {
        const inheritStrs = ListUtils.unwrapList(node.base.inhRelations).map(rel => this.visit(rel, context));
        output.push(`PARTITION OF ${inheritStrs.join(', ')}`);
        if (node.base.partbound.is_default) {
          output.push('DEFAULT');
        }
      } else {
        const inheritStrs = ListUtils.unwrapList(node.base.inhRelations).map(rel => this.visit(rel, context));
        output.push(`INHERITS (${inheritStrs.join(', ')})`);
      }
    }

    if (node.servername) {
      output.push('SERVER');
      output.push(QuoteUtils.quoteIdentifier(node.servername));
    }

    if (node.options && node.options.length > 0) {
      const foreignTableContext = context.spawn('CreateForeignTableStmt');
      const optionStrs = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, foreignTableContext));
      output.push(`OPTIONS (${optionStrs.join(', ')})`);
    }

    return output.join(' ');
  }
}
