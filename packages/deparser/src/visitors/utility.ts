import { QuoteUtils } from '@pgsql/quotes';
import { Node } from '@pgsql/types';
import * as t from '@pgsql/types';

import { keywordValue } from '../utils/keywords';
import { ListUtils } from '../utils/list-utils';
import { nameOf, stringValue } from '../utils/node-utils';
import { DROP_UNSUPPORTED_OBJECT_TYPES, GRANT_NAMED_OBJECT_TYPES, GRANT_PLURAL_KEYWORDS, RENAME_UNSUPPORTED_OBJECT_TYPES } from '../utils/object-type-keywords';
import { DeparserContext } from './base';
import { ObjectVisitors } from './objects';

const isolationLevels = ['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE'];

// Object types whose two-part name in ALTER ... SET SCHEMA is schema.name
const SCHEMA_QUALIFIED_OBJECT_TYPES: (t.ObjectType | undefined)[] = [
  'OBJECT_DOMAIN',
  'OBJECT_TYPE',
  'OBJECT_CONVERSION',
  'OBJECT_TSPARSER',
  'OBJECT_TSCONFIGURATION',
  'OBJECT_TSTEMPLATE',
  'OBJECT_TSDICTIONARY',
];

// Transactions, settings, privileges, comments, renames, drops and other utility statements
export abstract class UtilityVisitors extends ObjectVisitors {
  private transactionFlag(arg: Node | undefined): boolean {
    if (!arg) {
      return false;
    }
    const data = this.getNodeData(arg);
    if (data.ival !== undefined) {
      return (typeof data.ival === 'object' ? data.ival.ival : data.ival) === 1;
    }
    const value = stringValue(arg);
    return typeof value === 'string' && (value.toLowerCase() === 'on' || value.toLowerCase() === 'true');
  }

  TransactionStmt(node: t.TransactionStmt, context: DeparserContext): string {
    const output: string[] = [];

    switch (node.kind) {
    case 'TRANS_STMT_BEGIN':
      output.push('BEGIN');
      break;
    case 'TRANS_STMT_START':
      output.push('START TRANSACTION');
      break;
    case 'TRANS_STMT_COMMIT':
      output.push('COMMIT');
      break;
    case 'TRANS_STMT_ROLLBACK':
      output.push('ROLLBACK');
      break;
    case 'TRANS_STMT_SAVEPOINT':
      output.push('SAVEPOINT');
      if (node.savepoint_name) {
        output.push(QuoteUtils.quoteIdentifier(node.savepoint_name));
      }
      break;
    case 'TRANS_STMT_RELEASE':
      output.push('RELEASE SAVEPOINT');
      if (node.savepoint_name) {
        output.push(QuoteUtils.quoteIdentifier(node.savepoint_name));
      }
      break;
    case 'TRANS_STMT_ROLLBACK_TO':
      output.push('ROLLBACK TO');
      if (node.savepoint_name) {
        output.push(QuoteUtils.quoteIdentifier(node.savepoint_name));
      }
      break;
    case 'TRANS_STMT_PREPARE':
      output.push('PREPARE TRANSACTION');
      if (node.gid) {
        output.push(QuoteUtils.escape(node.gid));
      }
      break;
    case 'TRANS_STMT_COMMIT_PREPARED':
      output.push('COMMIT PREPARED');
      if (node.gid) {
        output.push(QuoteUtils.escape(node.gid));
      }
      break;
    case 'TRANS_STMT_ROLLBACK_PREPARED':
      output.push('ROLLBACK PREPARED');
      if (node.gid) {
        output.push(QuoteUtils.escape(node.gid));
      }
      break;
    default:
      throw new Error(`Unsupported TransactionStmt kind: ${node.kind}`);
    }

    // Handle transaction options (e.g., READ ONLY, ISOLATION LEVEL)
    if (node.options && node.options.length > 0) {
      const options = ListUtils.unwrapList(node.options).map(option => {
        if (option.DefElem) {
          const defElem = option.DefElem;
          if (defElem.defname === 'transaction_read_only') {
            return this.transactionFlag(defElem.arg) ? 'READ ONLY' : 'READ WRITE';
          } else if (defElem.defname === 'transaction_isolation') {
            return `ISOLATION LEVEL ${keywordValue(stringValue(defElem.arg), isolationLevels, 'isolation level')}`;
          } else if (defElem.defname === 'transaction_deferrable') {
            return this.transactionFlag(defElem.arg) ? 'DEFERRABLE' : 'NOT DEFERRABLE';
          }
        }
        return this.visit(option, context);
      }).filter(Boolean);

      if (options.length > 0) {
        output.push(options.join(', '));
      }
    }

    if (node.chain) {
      output.push('AND CHAIN');
    }

    return output.join(' ');
  }

  VariableSetStmt(node: t.VariableSetStmt, context: DeparserContext): string {
    switch (node.kind) {
    case 'VAR_SET_VALUE':
      const localPrefix = node.is_local ? 'LOCAL ' : '';
      if (node.jumble_args && node.name === 'xmloption') {
        const xmlOption = keywordValue(stringValue(ListUtils.unwrapList(node.args)[0]), ['DOCUMENT', 'CONTENT'], 'XML option');
        return `SET ${localPrefix}XML OPTION ${xmlOption}`;
      }
      const args = node.args ? ListUtils.unwrapList(node.args).map(arg => {
        const nodeData = this.getNodeData(arg);
        if (nodeData.sval !== undefined) {
          const svalValue = stringValue(arg) as string;
          if (!/^[a-z_][a-z0-9_]*$/.test(svalValue) || svalValue.includes(' ') || svalValue.includes('-') || /[A-Z]/.test(svalValue) || /^\d/.test(svalValue) || svalValue.includes('.') || svalValue.includes('$') || svalValue.toLowerCase() === 'all' || /^[+-]\d/.test(svalValue)) {
            return QuoteUtils.escape(svalValue);
          }
          return svalValue;
        }
        return this.visit(arg, context);
      }).join(', ') : '';

      if (node.jumble_args && node.name === 'timezone') {
        return `SET ${localPrefix}TIME ZONE ${args}`;
      }

      // Handle args - always include TO clause if args exist (even if empty string)
      const paramName = QuoteUtils.quoteIdentifier(node.name);
      if (!node.args || node.args.length === 0) {
        return `SET ${localPrefix}${paramName}`;
      }
      return `SET ${localPrefix}${paramName} TO ${args}`;
    case 'VAR_SET_DEFAULT':
      if (node.jumble_args && node.name === 'timezone') {
        return `SET ${node.is_local ? 'LOCAL ' : ''}TIME ZONE DEFAULT`;
      }
      const defaultParamName = QuoteUtils.quoteIdentifier(node.name);
      return `SET ${defaultParamName} TO DEFAULT`;
    case 'VAR_SET_CURRENT':
      const currentParamName = QuoteUtils.quoteIdentifier(node.name);
      return `SET ${currentParamName} FROM CURRENT`;
    case 'VAR_SET_MULTI':
      if (node.name === 'TRANSACTION' || node.name === 'SESSION CHARACTERISTICS') {
        // Handle SET TRANSACTION statements specially
        const transactionOptions: string[] = [];
        if (node.args) {
          const args = ListUtils.unwrapList(node.args);
          for (const arg of args) {
            if (arg.DefElem) {
              const defElem = arg.DefElem;
              if (defElem.defname === 'transaction_isolation') {
                const level = keywordValue(stringValue(defElem.arg), isolationLevels, 'isolation level');
                transactionOptions.push(`ISOLATION LEVEL ${level}`);
              } else if (defElem.defname === 'transaction_read_only') {
                transactionOptions.push(this.transactionFlag(defElem.arg) ? 'READ ONLY' : 'READ WRITE');
              } else if (defElem.defname === 'transaction_deferrable') {
                transactionOptions.push(this.transactionFlag(defElem.arg) ? 'DEFERRABLE' : 'NOT DEFERRABLE');
              } else {
                throw new Error('Invalid transaction option');
              }
            }
          }
        }
        if (node.name === 'SESSION CHARACTERISTICS') {
          return `SET SESSION CHARACTERISTICS AS TRANSACTION ${transactionOptions.join(', ')}`;
        } else {
          return `SET TRANSACTION ${transactionOptions.join(', ')}`;
        }
      } else {
        // Handle other multi-variable sets
        const assignments = node.args ? ListUtils.unwrapList(node.args).map(arg => {
          if (arg.VariableSetStmt) {
            return this.VariableSetStmt(arg.VariableSetStmt, context);
          }
          return this.visit(arg, context);
        }).join(', ') : '';
        return `SET ${assignments}`;
      }
    case 'VAR_RESET':
      const resetParamName = QuoteUtils.quoteIdentifier(node.name);
      return `RESET ${resetParamName}`;
    case 'VAR_RESET_ALL':
      return 'RESET ALL';
    default:
      throw new Error(`Unsupported VariableSetStmt kind: ${node.kind}`);
    }
  }

  VariableShowStmt(node: t.VariableShowStmt, context: DeparserContext): string {
    if (node.name === 'all') {
      return 'SHOW ALL';
    }
    return `SHOW ${this.quoteParameterName(node.name, 'SHOW')}`;
  }

  private quoteParameterName(name: string, clause: 'SHOW' | 'PARAMETER'): string {
    const parts = name.split('.');
    if (!parts.some(part => !part)) {
      return parts.map(part => QuoteUtils.quoteIdentifier(part)).join('.');
    }
    const encoder = new TextEncoder();
    const boundaries = new Map<number, number>();
    for (let start = name.length - 1; start >= 0; start--) {
      if (start > 0 && name[start - 1] !== '.') continue;
      if (name.length - start <= 63 && encoder.encode(name.slice(start)).length <= 63) {
        boundaries.set(start, name.length);
        continue;
      }
      for (let end = start + 1; end < name.length - 1; end++) {
        if (end - start > 63 || encoder.encode(name.slice(start, end)).length > 63) break;
        if (name[end] === '.' && boundaries.has(end + 1)) {
          boundaries.set(start, end);
        }
      }
    }
    if (!boundaries.has(0)) {
      throw new Error(`${clause} name cannot be split into identifiers of at most 63 bytes`);
    }
    const segments: string[] = [];
    for (let start = 0; start < name.length;) {
      const end = boundaries.get(start)!;
      segments.push(QuoteUtils.quoteIdentifier(name.slice(start, end)));
      start = end + 1;
    }
    return segments.join('.');
  }

  DropStmt(node: t.DropStmt, context: DeparserContext): string {
    const output: string[] = ['DROP'];

    if (node.removeType) {
      if (DROP_UNSUPPORTED_OBJECT_TYPES.includes(node.removeType)) {
        throw new Error(`Unsupported DROP object type: ${node.removeType}`);
      }
      output.push(this.getObjectTypeKeyword(node.removeType));
    }

    if (node.concurrent) {
      output.push('CONCURRENTLY');
    }

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    const objects = ListUtils.unwrapList(node.objects)
      .map(object => this.dropObjectName(node.removeType, object, context))
      .filter(name => name && name.trim())
      .join(', ');
    if (objects) {
      output.push(objects);
    }

    if (node.behavior === 'DROP_CASCADE') {
      output.push('CASCADE');
    }
    // Only add RESTRICT if it was explicitly specified in the original SQL

    return output.join(' ');
  }

  private dropObjectName(removeType: t.ObjectType | undefined, object: Node | Node[], context: DeparserContext): string {
    if (Array.isArray(object)) {
      return object.map(part => this.visit(part, context)).filter(name => name && name.trim()).join('.');
    }
    if (!('List' in object)) {
      return this.visit(object, context.spawn('DropStmt', { objtype: removeType }));
    }
    if (removeType === 'OBJECT_OPFAMILY' || removeType === 'OBJECT_OPCLASS') {
      return this.accessMethodObjectName(object, context);
    }

    const parts = ListUtils.unwrapList(object)
      .map(item => nameOf(item) ? QuoteUtils.quoteIdentifier(nameOf(item)) : this.visit(item, context))
      .filter(name => name && name.trim());

    switch (removeType) {
    case 'OBJECT_POLICY':
    case 'OBJECT_TRIGGER':
    case 'OBJECT_RULE':
      if (parts.length === 2 || parts.length === 3) {
        const name = parts.pop();
        return `${name} ON ${parts.join('.')}`;
      }
      break;
    case 'OBJECT_CAST':
      if (parts.length === 2) {
        return `(${parts[0]} AS ${parts[1]})`;
      }
      break;
    case 'OBJECT_TRANSFORM':
      if (parts.length === 2) {
        return `FOR ${parts[0]} LANGUAGE ${parts[1]}`;
      }
      break;
    }
    return parts.join('.');
  }

  CopyStmt(node: t.CopyStmt, context: DeparserContext): string {
    const output: string[] = ['COPY'];

    if (node.relation) {
      const relationStr = this.RangeVar(node.relation, context);
      output.push(relationStr);
    } else if (node.query) {
      const queryStr = this.visit(node.query, context);
      output.push(`(${queryStr})`);
    }

    if (node.attlist && node.attlist.length > 0) {
      const columnList = ListUtils.unwrapList(node.attlist)
        .map(col => this.visit(col, context))
        .join(', ');
      output.push(`(${columnList})`);
    }

    if (node.is_from) {
      output.push('FROM');
    } else {
      output.push('TO');
    }

    if (node.is_program) {
      output.push('PROGRAM');
    }

    if (node.filename) {
      output.push(QuoteUtils.escape(node.filename));
    } else {
      output.push(node.is_from ? 'STDIN' : 'STDOUT');
    }

    if (node.options && node.options.length > 0) {
      output.push('WITH');
      const optionsStr = ListUtils.unwrapList(node.options)
        .map(opt => this.visit(opt, context.spawn('CopyStmt')))
        .join(', ');
      output.push(`(${optionsStr})`);
    }

    if (node.whereClause) {
      output.push('WHERE');
      const whereStr = this.visit(node.whereClause, context);
      output.push(whereStr);
    }

    return output.join(' ');
  }

  PrepareStmt(node: t.PrepareStmt, context: DeparserContext): string {
    const output: string[] = ['PREPARE'];

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    }

    if (node.argtypes && node.argtypes.length > 0) {
      const argTypes = ListUtils.unwrapList(node.argtypes)
        .map(argType => this.visit(argType, context))
        .join(', ');
      output.push(`(${argTypes})`);
    }

    output.push('AS');

    if (node.query) {
      output.push(this.visit(node.query, context));
    }

    return output.join(' ');
  }

  ExecuteStmt(node: t.ExecuteStmt, context: DeparserContext): string {
    const output: string[] = ['EXECUTE'];

    if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    }

    if (node.params && node.params.length > 0) {
      const params = ListUtils.unwrapList(node.params)
        .map(param => this.visit(param, context))
        .join(', ');
      output.push(`(${params})`);
    }

    return output.join(' ');
  }

  DeallocateStmt(node: t.DeallocateStmt, context: DeparserContext): string {
    const output: string[] = ['DEALLOCATE'];

    if (node.isall) {
      output.push('ALL');
    } else if (node.name) {
      output.push(QuoteUtils.quoteIdentifier(node.name));
    }

    return output.join(' ');
  }

  NotifyStmt(node: t.NotifyStmt, context: DeparserContext): string {
    const output: string[] = ['NOTIFY'];

    if (node.conditionname) {
      output.push(QuoteUtils.quoteIdentifier(node.conditionname));
    }

    if (node.payload !== null && node.payload !== undefined) {
      output.push(',');
      output.push(QuoteUtils.escape(node.payload));
    }

    return output.join(' ');
  }

  ListenStmt(node: t.ListenStmt, context: DeparserContext): string {
    const output: string[] = ['LISTEN'];

    if (node.conditionname) {
      output.push(QuoteUtils.quoteIdentifier(node.conditionname));
    }

    return output.join(' ');
  }

  UnlistenStmt(node: t.UnlistenStmt, context: DeparserContext): string {
    const output: string[] = ['UNLISTEN'];

    if (node.conditionname) {
      output.push(QuoteUtils.quoteIdentifier(node.conditionname));
    } else {
      output.push('*');
    }

    return output.join(' ');
  }

  CheckPointStmt(node: t.CheckPointStmt, context: DeparserContext): string {
    return 'CHECKPOINT';
  }

  LoadStmt(node: t.LoadStmt, context: DeparserContext): string {
    if (!node.filename) {
      throw new Error('LoadStmt requires filename');
    }
    return `LOAD ${QuoteUtils.escape(node.filename)}`;
  }

  DiscardStmt(node: t.DiscardStmt, context: DeparserContext): string {
    switch (node.target) {
    case 'DISCARD_ALL':
      return 'DISCARD ALL';
    case 'DISCARD_PLANS':
      return 'DISCARD PLANS';
    case 'DISCARD_SEQUENCES':
      return 'DISCARD SEQUENCES';
    case 'DISCARD_TEMP':
      return 'DISCARD TEMP';
    default:
      throw new Error(`Unsupported DiscardStmt target: ${node.target}`);
    }
  }

  // Operator classes and families are named [access_method, ...name] and print as "name USING access_method"
  private accessMethodObjectName(object: Node, context: DeparserContext): string {
    const [accessMethod, ...name] = 'List' in object ? ListUtils.unwrapList(object).map(nameOf) : [];
    if (name.length < 1 || name.length > 2) {
      return this.visit(object, context);
    }
    return `${QuoteUtils.quoteDottedName(name)} USING ${QuoteUtils.quoteIdentifier(accessMethod)}`;
  }

  CommentStmt(node: t.CommentStmt, context: DeparserContext): string {
    const output: string[] = ['COMMENT ON'];

    if (node.objtype) {
      output.push(node.objtype === 'OBJECT_DOMCONSTRAINT'
        ? 'CONSTRAINT'
        : this.getObjectTypeKeyword(node.objtype));
    }

    if (node.object) {
      // Handle object names specially for CommentStmt
      if (node.object && typeof node.object === 'object' && 'List' in node.object) {
        const list = node.object.List as t.List;
        if (list.items && list.items.length > 0) {
          const objectParts = ListUtils.unwrapList(list.items)
            .map(item => this.visit(item, context));

          if (node.objtype === 'OBJECT_TABCONSTRAINT') {
            if (objectParts.length === 3) {
              const [schema, table, constraint] = objectParts;
              output.push(constraint);
              output.push('ON');
              output.push(`${schema}.${table}`);
            } else if (objectParts.length === 2) {
              const [table, constraint] = objectParts;
              output.push(constraint);
              output.push('ON');
              output.push(table);
            } else {
              output.push(objectParts.join('.'));
            }
          } else if (node.objtype === 'OBJECT_DOMCONSTRAINT') {
            if (objectParts.length === 2) {
              const [domain, constraint] = objectParts;
              output.push(constraint, 'ON DOMAIN', domain);
            } else {
              output.push(objectParts.join('.'));
            }
          } else if (node.objtype === 'OBJECT_TRIGGER') {
            if (objectParts.length >= 2) {
              output.push(objectParts[objectParts.length - 1]);
              output.push('ON');
              output.push(objectParts.slice(0, -1).join('.'));
            } else {
              output.push(objectParts.join('.'));
            }
          } else if (node.objtype === 'OBJECT_RULE') {
            if (objectParts.length >= 2) {
              output.push(objectParts[objectParts.length - 1]);
              output.push('ON');
              output.push(objectParts.slice(0, -1).join('.'));
            } else {
              output.push(objectParts.join('.'));
            }
          } else if (node.objtype === 'OBJECT_OPERATOR') {
            // Handle OPERATOR syntax: COMMENT ON OPERATOR -(NONE, integer) IS 'comment'
            // For operators, we need to handle ObjectWithArgs structure
            if (node.object && (node.object as any).ObjectWithArgs) {
              const objWithArgs = (node.object as any).ObjectWithArgs;
              const operatorName = this.qualifiedOperatorName(objWithArgs.objname);

              const args: string[] = [];
              if (objWithArgs.objargs) {
                objWithArgs.objargs.forEach((arg: any) => {
                  if (!arg || Object.keys(arg).length === 0) {
                    args.push('NONE');
                  } else if (arg.TypeName) {
                    const typeName = this.visit(arg, context);
                    args.push(typeName);
                  } else {
                    args.push('unknown');
                  }
                });
              }

              output.push(`${operatorName} (${args.join(', ')})`);
            } else {
              output.push(objectParts.join('.'));
            }
          } else if (node.objtype === 'OBJECT_OPCLASS' || node.objtype === 'OBJECT_OPFAMILY') {
            // Handle OPERATOR CLASS/FAMILY syntax: don't prefix with schema
            if (objectParts.length >= 2) {
              const [accessMethod, ...className] = objectParts;
              output.push(`${className.join('.')} USING ${accessMethod}`);
            } else {
              output.push(objectParts.join(' USING '));
            }
          } else if (node.objtype === 'OBJECT_POLICY') {
            // Handle POLICY syntax: COMMENT ON POLICY policy_name ON table_name IS 'comment'
            if (objectParts.length === 3) {
              const [schema, table, policy] = objectParts;
              output.push(policy);
              output.push('ON');
              output.push(`${schema}.${table}`);
            } else if (objectParts.length === 2) {
              const [table, policy] = objectParts;
              output.push(policy);
              output.push('ON');
              output.push(table);
            } else {
              output.push(objectParts.join('.'));
            }
          } else if (node.objtype === 'OBJECT_TRANSFORM') {
            // Handle TRANSFORM syntax: COMMENT ON TRANSFORM FOR type LANGUAGE language IS 'comment'
            if (objectParts.length === 2) {
              const [type, language] = objectParts;
              output.push('FOR');
              output.push(type);
              output.push('LANGUAGE');
              output.push(language);
            } else {
              output.push(objectParts.join('.'));
            }
          } else if (node.objtype === 'OBJECT_CAST' && objectParts.length === 2) {
            output.push(`(${objectParts[0]} AS ${objectParts[1]})`);
          } else {
            output.push(objectParts.join('.'));
          }
        }
      } else if (node.objtype === 'OBJECT_OPERATOR' && node.object && (node.object as any).ObjectWithArgs) {
        // Handle direct ObjectWithArgs for OPERATOR syntax: COMMENT ON OPERATOR -(NONE, integer) IS 'comment'
        const objWithArgs = (node.object as any).ObjectWithArgs;
        const operatorName = this.qualifiedOperatorName(objWithArgs.objname);

        const args: string[] = [];
        if (objWithArgs.objargs) {
          objWithArgs.objargs.forEach((arg: any) => {
            if (!arg || Object.keys(arg).length === 0) {
              args.push('NONE');
            } else if (arg.TypeName) {
              const typeName = this.visit(arg, context);
              args.push(typeName);
            } else {
              args.push('unknown');
            }
          });
        }

        output.push(`${operatorName}(${args.join(', ')})`);
      } else {
        const objContext = context.spawn('CommentStmt', { objtype: node.objtype });
        output.push(this.visit(node.object, objContext));
      }
    }

    output.push('IS');

    if (node.comment === null || node.comment === undefined) {
      output.push('NULL');
    } else if (node.comment) {
      output.push(QuoteUtils.formatEString(node.comment));
    }

    return output.join(' ');
  }

  LockStmt(node: t.LockStmt, context: DeparserContext): string {
    const output: string[] = ['LOCK', 'TABLE'];

    if (node.relations && node.relations.length > 0) {
      const relations = ListUtils.unwrapList(node.relations)
        .map(rel => this.visit(rel, context))
        .join(', ');
      output.push(relations);
    }

    if (node.mode !== undefined) {
      const lockModes = [
        '',                       // mode 0 (unused)
        'ACCESS SHARE',           // mode 1
        'ROW SHARE',              // mode 2
        'ROW EXCLUSIVE',          // mode 3
        'SHARE UPDATE EXCLUSIVE', // mode 4
        'SHARE',                  // mode 5
        'SHARE ROW EXCLUSIVE',    // mode 6
        'EXCLUSIVE',              // mode 7
        'ACCESS EXCLUSIVE'        // mode 8
      ];

      if (node.mode >= 1 && node.mode < lockModes.length) {
        output.push('IN', lockModes[node.mode], 'MODE');
      }
    }

    if (node.nowait) {
      output.push('NOWAIT');
    }

    return output.join(' ');
  }

  DoStmt(node: t.DoStmt, context: DeparserContext): string {
    const output: string[] = ['DO'];

    if (node.args && node.args.length > 0) {
      const doContext = context.spawn('DoStmt');
      const args = ListUtils.unwrapList(node.args);

      const processedArgs: string[] = [];

      for (const arg of args) {
        const nodeType = this.getNodeType(arg);
        if (nodeType === 'DefElem') {
          const defElem = this.getNodeData(arg) as any;
          if (defElem.defname === 'language') {
            const langValue = this.visit(defElem.arg, doContext);
            processedArgs.push(`LANGUAGE ${langValue}`);
          } else if (defElem.defname === 'as') {
            // Handle code block with configurable delimiter
            const argNodeType = this.getNodeType(defElem.arg);
            if (argNodeType === 'String') {
              const stringNode = this.getNodeData(defElem.arg) as any;
              const delimiter = this.getFunctionDelimiter(stringNode.sval);
              processedArgs.push(`${delimiter}${stringNode.sval}${delimiter}`);
            } else {
              processedArgs.push(this.visit(defElem.arg, doContext));
            }
          }
        }
      }

      output.push(...processedArgs);
    }

    return output.join(' ');
  }

  ConstraintsSetStmt(node: t.ConstraintsSetStmt, context: DeparserContext): string {
    const output: string[] = ['SET', 'CONSTRAINTS'];

    if (node.constraints && node.constraints.length > 0) {
      const constraints = ListUtils.unwrapList(node.constraints).map(constraint => this.visit(constraint, context));
      output.push(constraints.join(', '));
    } else {
      output.push('ALL');
    }

    output.push(node.deferred ? 'DEFERRED' : 'IMMEDIATE');

    return output.join(' ');
  }

  AlterSystemStmt(node: t.AlterSystemStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'SYSTEM'];

    if (node.setstmt) {
      output.push(this.VariableSetStmt(node.setstmt, context));
    }

    return output.join(' ');
  }

  VacuumRelation(node: t.VacuumRelation, context: DeparserContext): string {
    const output: string[] = [];

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }

    if (node.va_cols && node.va_cols.length > 0) {
      output.push('(');
      const columns = ListUtils.unwrapList(node.va_cols).map(col => this.visit(col, context));
      output.push(columns.join(', '));
      output.push(')');
    }

    return output.join(' ');
  }

  DropOwnedStmt(node: t.DropOwnedStmt, context: DeparserContext): string {
    const output: string[] = ['DROP', 'OWNED', 'BY'];

    if (node.roles && node.roles.length > 0) {
      const roles = ListUtils.unwrapList(node.roles).map(role => this.visit(role, context));
      output.push(roles.join(', '));
    }

    if (node.behavior) {
      switch (node.behavior) {
      case 'DROP_CASCADE':
        output.push('CASCADE');
        break;
      case 'DROP_RESTRICT':
        output.push('RESTRICT');
        break;
      }
    }

    return output.join(' ');
  }

  ReassignOwnedStmt(node: t.ReassignOwnedStmt, context: DeparserContext): string {
    const output: string[] = ['REASSIGN', 'OWNED', 'BY'];

    if (node.roles && node.roles.length > 0) {
      const roles = ListUtils.unwrapList(node.roles).map(role => this.visit(role, context));
      output.push(roles.join(', '));
    }

    output.push('TO');

    if (node.newrole) {
      output.push(this.RoleSpec(node.newrole, context));
    }

    return output.join(' ');
  }

  ClosePortalStmt(node: t.ClosePortalStmt, context: DeparserContext): string {
    const output: string[] = ['CLOSE'];

    if (node.portalname) {
      output.push(QuoteUtils.quoteIdentifier(node.portalname));
    } else {
      output.push('ALL');
    }

    return output.join(' ');
  }

  FetchStmt(node: t.FetchStmt, context: DeparserContext): string {
    const output: string[] = [node.ismove ? 'MOVE' : 'FETCH'];

    // PostgreSQL uses LONG_MAX: 32-bit in WASM, 64-bit in native builds.
    const howMany = node.howMany as any;
    const isAll = howMany === 2147483647 || howMany === 9223372036854776000;

    // Handle direction first, then check for ALL within each direction
    if (node.direction) {
      switch (node.direction) {
      case 'FETCH_FORWARD':
        if (isAll) {
          output.push('FORWARD', 'ALL');
        } else if (node.howMany !== undefined && node.howMany !== null) {
          output.push('FORWARD', node.howMany.toString());
        } else {
          output.push('FORWARD');
        }
        break;
      case 'FETCH_BACKWARD':
        if (isAll) {
          output.push('BACKWARD', 'ALL');
        } else if (node.howMany !== undefined && node.howMany !== null) {
          output.push('BACKWARD', node.howMany.toString());
        } else {
          output.push('BACKWARD');
        }
        break;
      case 'FETCH_ABSOLUTE':
        if (node.howMany !== undefined && node.howMany !== null) {
          output.push('ABSOLUTE', node.howMany.toString());
        }
        break;
      case 'FETCH_RELATIVE':
        if (node.howMany !== undefined && node.howMany !== null) {
          output.push('RELATIVE', node.howMany.toString());
        } else {
          output.push('RELATIVE', '0');
        }
        break;
      default:
        throw new Error(`Unsupported FetchStmt direction: ${node.direction}`);
      }
    } else if (isAll) {
      // Handle plain "ALL" without direction
      output.push('ALL');
    }

    if (node.portalname) {
      output.push(QuoteUtils.quoteIdentifier(node.portalname));
    }

    return output.join(' ');
  }

  ImportForeignSchemaStmt(node: t.ImportForeignSchemaStmt, context: DeparserContext): string {
    const output: string[] = ['IMPORT', 'FOREIGN', 'SCHEMA'];

    if (node.remote_schema) {
      output.push(QuoteUtils.quoteIdentifier(node.remote_schema));
    }

    if (node.list_type) {
      switch (node.list_type) {
      case 'FDW_IMPORT_SCHEMA_ALL':
        break;
      case 'FDW_IMPORT_SCHEMA_LIMIT_TO':
        output.push('LIMIT', 'TO');
        if (node.table_list && node.table_list.length > 0) {
          const tables = ListUtils.unwrapList(node.table_list).map(table => this.visit(table, context));
          output.push(`(${tables.join(', ')})`);
        }
        break;
      case 'FDW_IMPORT_SCHEMA_EXCEPT':
        output.push('EXCEPT');
        if (node.table_list && node.table_list.length > 0) {
          const tables = ListUtils.unwrapList(node.table_list).map(table => this.visit(table, context));
          output.push(`(${tables.join(', ')})`);
        }
        break;
      default:
        throw new Error(`Unsupported ImportForeignSchemaStmt list_type: ${node.list_type}`);
      }
    }

    output.push('FROM', 'SERVER');

    if (node.server_name) {
      output.push(QuoteUtils.quoteIdentifier(node.server_name));
    }

    output.push('INTO');

    if (node.local_schema) {
      output.push(QuoteUtils.quoteIdentifier(node.local_schema));
    }

    if (node.options && node.options.length > 0) {
      const importSchemaContext = context.spawn('ImportForeignSchemaStmt');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, importSchemaContext));
      output.push(`OPTIONS (${options.join(', ')})`);
    }

    return output.join(' ');
  }

  VacuumStmt(node: t.VacuumStmt, context: DeparserContext): string {
    const output: string[] = [node.is_vacuumcmd ? 'VACUUM' : 'ANALYZE'];

    if (node.options && node.options.length > 0) {
      const options = ListUtils.unwrapList(node.options).map(option => this.visit(option, context));
      output.push(`(${options.join(', ')})`);
    }

    if (node.rels && node.rels.length > 0) {
      const relations = ListUtils.unwrapList(node.rels).map(rel => this.visit(rel, context));
      output.push(relations.join(', '));
    }

    return output.join(' ');
  }

  ExplainStmt(node: t.ExplainStmt, context: DeparserContext): string {
    const output: string[] = ['EXPLAIN'];

    if (node.options && node.options.length > 0) {
      const explainContext = context.spawn('ExplainStmt');
      const options = ListUtils.unwrapList(node.options).map(option => this.visit(option, explainContext));
      output.push(`(${options.join(', ')})`);
    }

    if (node.query) {
      output.push(this.visit(node.query, context));
    }

    return output.join(' ');
  }

  CallStmt(node: t.CallStmt, context: DeparserContext): string {
    const output: string[] = ['CALL'];

    if (node.funccall) {
      const funcCall = node.funccall as any;

      if (funcCall.funcname && funcCall.funcname.length > 0) {
        const funcNameParts = funcCall.funcname.map((nameNode: any, index: number) => {
          if (nameNode.String) {
            return index === 0
              ? QuoteUtils.quoteIdentifier(nameNode.String.sval)
              : QuoteUtils.quoteIdentifierAfterDot(nameNode.String.sval);
          }
          return this.visit(nameNode, context);
        });
        const funcName = funcNameParts.join('.');

        let argsStr = '';
        if (funcCall.args && funcCall.args.length > 0) {
          const argStrs = funcCall.args.map((arg: any) => this.visit(arg, context));
          argsStr = `(${argStrs.join(', ')})`;
        } else {
          argsStr = '()';
        }

        output.push(`${funcName}${argsStr}`);
      }
    } else if (node.funcexpr) {
      output.push(this.FuncExpr(node.funcexpr, context));
    } else {
      throw new Error('CallStmt requires either funccall or funcexpr');
    }

    return output.join(' ');
  }

  RenameStmt(node: t.RenameStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER'];

    if (!node.renameType) {
      throw new Error('RenameStmt requires renameType');
    }

    switch (node.renameType) {
    case 'OBJECT_COLUMN':
      if (node.relationType === 'OBJECT_FOREIGN_TABLE') {
        output.push('FOREIGN TABLE');
      } else if (node.relationType === 'OBJECT_VIEW') {
        output.push('VIEW');
      } else {
        output.push('TABLE');
      }
      break;
    case 'OBJECT_TABCONSTRAINT':
      output.push('TABLE');
      break;
    case 'OBJECT_ATTRIBUTE':
      if (node.relationType === 'OBJECT_TYPE') {
        output.push('TYPE');
      } else {
        output.push('TABLE'); // fallback for other relation types
      }
      break;
    case 'OBJECT_POLICY':
    case 'OBJECT_TRIGGER':
      output.push(this.getObjectTypeKeyword(node.renameType));
      if (node.subname) {
        output.push(QuoteUtils.quoteIdentifier(node.subname));
      }
      break;
    default:
      if (RENAME_UNSUPPORTED_OBJECT_TYPES.includes(node.renameType)) {
        throw new Error(`Unsupported RenameStmt renameType: ${node.renameType}`);
      }
      output.push(this.getObjectTypeKeyword(node.renameType));
    }

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    // Handle OBJECT_RULE special case: rule_name ON table_name format
    if (node.renameType === 'OBJECT_RULE' && node.subname && node.relation) {
      output.push(QuoteUtils.quoteIdentifier(node.subname));
      output.push('ON');
      output.push(this.RangeVar(node.relation, context));
    } else if (node.relation) {
      const rangeVarContext = context.spawn('RenameStmt', { objtype: node.relationType });

      // Add ON keyword for policy and trigger operations
      if (node.renameType === 'OBJECT_POLICY' || node.renameType === 'OBJECT_TRIGGER') {
        output.push('ON');
      }

      output.push(this.RangeVar(node.relation, rangeVarContext));
    } else if (node.object) {
      // Handle operator family and operator class objects specially to format name USING access_method correctly
      if (node.renameType === 'OBJECT_OPFAMILY' || node.renameType === 'OBJECT_OPCLASS') {
        output.push(this.accessMethodObjectName(node.object, context));
      } else if ((node.renameType === 'OBJECT_TYPE' || node.renameType === 'OBJECT_DOMAIN' || node.renameType === 'OBJECT_STATISTIC_EXT') && (node.object as any).List) {
        // Qualified type names - join List parts with dots
        const items = ListUtils.unwrapList(node.object as any);
        const parts = items
          .map((item: any) => item.String?.sval)
          .filter((s: any) => typeof s === 'string')
          .map((s: string) => QuoteUtils.quoteIdentifier(s));
        output.push(parts.join('.'));
      } else if (node.renameType === 'OBJECT_SCHEMA' && (node.object as any).List) {
        // Handle schema names - extract from List structure
        const items = ListUtils.unwrapList(node.object as any);
        if (items.length > 0 && items[0].String) {
          output.push(QuoteUtils.quoteIdentifier(items[0].String.sval));
        } else {
          output.push(this.visit(node.object, context));
        }
      } else {
        output.push(this.visit(node.object, context));
      }
    }

    if (node.renameType === 'OBJECT_COLUMN' && node.subname) {
      output.push('RENAME COLUMN', QuoteUtils.quoteIdentifier(node.subname), 'TO');
    } else if (node.renameType === 'OBJECT_DOMCONSTRAINT' && node.subname) {
      output.push('RENAME CONSTRAINT', QuoteUtils.quoteIdentifier(node.subname), 'TO');
    } else if (node.renameType === 'OBJECT_TABCONSTRAINT' && node.subname) {
      output.push('RENAME CONSTRAINT', QuoteUtils.quoteIdentifier(node.subname), 'TO');
    } else if (node.renameType === 'OBJECT_ATTRIBUTE' && node.subname) {
      output.push('RENAME ATTRIBUTE', QuoteUtils.quoteIdentifier(node.subname), 'TO');
    } else if (node.renameType === 'OBJECT_ROLE' && node.subname) {
      output.push(QuoteUtils.quoteIdentifier(node.subname), 'RENAME TO');
    } else if (node.renameType === 'OBJECT_SCHEMA' && node.subname) {
      output.push(QuoteUtils.quoteIdentifier(node.subname), 'RENAME TO');
    } else if (node.renameType === 'OBJECT_RULE') {
      output.push('RENAME TO');
    } else {
      output.push('RENAME TO');
    }

    if (!node.newname) {
      throw new Error('RenameStmt requires newname');
    }

    output.push(QuoteUtils.quoteIdentifier(node.newname));

    // Handle CASCADE/RESTRICT behavior for RENAME operations
    if (node.behavior === 'DROP_CASCADE') {
      output.push('CASCADE');
    }

    return output.join(' ');
  }

  AlterOwnerStmt(node: t.AlterOwnerStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER'];

    if (!node.objectType) {
      throw new Error('AlterOwnerStmt requires objectType');
    }

    output.push(this.getObjectTypeKeyword(node.objectType));

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    } else if (node.object) {
      // Handle operator family and operator class objects specially to format name USING access_method correctly
      if (node.objectType === 'OBJECT_OPFAMILY' || node.objectType === 'OBJECT_OPCLASS') {
        output.push(this.accessMethodObjectName(node.object, context));
      } else {
        output.push(this.visit(node.object, context));
      }
    }

    output.push('OWNER TO');

    if (!node.newowner) {
      throw new Error('AlterOwnerStmt requires newowner');
    }

    output.push(this.RoleSpec(node.newowner, context));

    return output.join(' ');
  }

  GrantStmt(node: t.GrantStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (node.is_grant) {
      output.push('GRANT');
    } else {
      output.push('REVOKE');
      if (node.grant_option) {
        output.push('GRANT OPTION FOR');
      }
    }

    if (node.privileges && node.privileges.length > 0) {
      const privilegeContext = context.spawn('GrantStmt');
      const privileges = ListUtils.unwrapList(node.privileges)
        .map(priv => this.visit(priv, privilegeContext))
        .join(', ');
      output.push(privileges);
    } else {
      output.push('ALL');
    }

    output.push('ON');

    // Handle object type specification only for ALTER DEFAULT PRIVILEGES context
    const pluralKeyword = Object.prototype.hasOwnProperty.call(GRANT_PLURAL_KEYWORDS, node.objtype ?? '')
      ? GRANT_PLURAL_KEYWORDS[node.objtype]
      : undefined;
    if (pluralKeyword && node.targtype === 'ACL_TARGET_DEFAULTS') {
      output.push(pluralKeyword);
    }

    switch (node.targtype) {
    case 'ACL_TARGET_OBJECT':
      if (node.objtype === 'OBJECT_FOREIGN_SERVER') {
        output.push('FOREIGN SERVER');
      } else if (GRANT_NAMED_OBJECT_TYPES.includes(node.objtype)) {
        output.push(this.getObjectTypeKeyword(node.objtype));
      }
      if (node.objects && node.objects.length > 0) {
        const qualifiedKinds = ['OBJECT_TYPE', 'OBJECT_DOMAIN'];
        const objects = ListUtils.unwrapList(node.objects)
          .map(obj => {
            if (node.objtype === 'OBJECT_PARAMETER_ACL' && obj.String) {
              return this.quoteParameterName(obj.String.sval, 'PARAMETER');
            }
            if (qualifiedKinds.includes(node.objtype) && obj.List) {
              return ListUtils.unwrapList(obj.List.items).map(item => this.visit(item, context)).join('.');
            }
            return this.visit(obj, context);
          })
          .join(', ');
        output.push(objects);
      }
      break;
    case 'ACL_TARGET_ALL_IN_SCHEMA':
      output.push(node.objtype === 'OBJECT_SCHEMA' || !pluralKeyword
        ? 'ALL TABLES IN SCHEMA'
        : `ALL ${pluralKeyword} IN SCHEMA`);
      if (node.objects && node.objects.length > 0) {
        const schemas = ListUtils.unwrapList(node.objects)
          .map(schema => this.visit(schema, context))
          .join(', ');
        output.push(schemas);
      }
      break;
    default:
      if (node.objects && node.objects.length > 0) {
        const qualifiedKinds = ['OBJECT_TYPE', 'OBJECT_DOMAIN'];
        const objects = ListUtils.unwrapList(node.objects)
          .map(obj => qualifiedKinds.includes(node.objtype) && (obj as any).List
            ? ListUtils.unwrapList((obj as any).List.items).map((item: any) => this.visit(item, context)).join('.')
            : this.visit(obj, context))
          .join(', ');
        output.push(objects);
      }
    }

    if (node.is_grant) {
      output.push('TO');
    } else {
      output.push('FROM');
    }

    if (node.grantees && node.grantees.length > 0) {
      const grantees = ListUtils.unwrapList(node.grantees)
        .map(grantee => this.visit(grantee, context))
        .join(', ');
      output.push(grantees);
    }

    if (node.grant_option && node.is_grant) {
      output.push('WITH GRANT OPTION');
    }

    if (node.grantor) {
      output.push('GRANTED BY', this.RoleSpec(node.grantor, context));
    }

    // Only add behavior clauses for REVOKE statements, not for GRANT statements in ALTER DEFAULT PRIVILEGES
    if (!node.is_grant) {
      if (node.behavior === 'DROP_CASCADE') {
        output.push('CASCADE');
      } else if (node.behavior === 'DROP_RESTRICT') {
        output.push('RESTRICT');
      }
    }

    return output.join(' ');
  }

  GrantRoleStmt(node: t.GrantRoleStmt, context: DeparserContext): string {
    const output: string[] = [];
    const optionKeywords = ['admin', 'inherit', 'set'];

    const options = ListUtils.unwrapList(node.opt)
      .map(opt => opt.DefElem)
      .filter((opt): opt is t.DefElem => !!opt && !!opt.defname);

    const optionValue = (opt: t.DefElem): boolean => {
      if (!opt.arg) return true;
      const argType = this.getNodeType(opt.arg);
      const argData = this.getNodeData(opt.arg);
      if (argType === 'Boolean') return argData.boolval !== false;
      if (argType === 'String') return argData.sval !== 'false';
      return true;
    };

    const roles = ListUtils.unwrapList(node.granted_roles)
      .map(role => role.AccessPriv?.priv_name
        ? QuoteUtils.quoteIdentifier(role.AccessPriv.priv_name)
        : this.visit(role, context))
      .join(', ');

    if (node.is_grant) {
      output.push('GRANT', roles, 'TO');
    } else {
      output.push('REVOKE');
      if (options.length > 0) {
        output.push(`${QuoteUtils.keywordOrIdentifier(options[0].defname, optionKeywords)} OPTION FOR`);
      }
      output.push(roles, 'FROM');
    }

    if (node.grantee_roles && node.grantee_roles.length > 0) {
      const grantees = ListUtils.unwrapList(node.grantee_roles)
        .map(grantee => this.visit(grantee, context))
        .join(', ');
      output.push(grantees);
    }

    if (node.is_grant && options.length > 0) {
      const withOptions = options.map(opt =>
        `${QuoteUtils.keywordOrIdentifier(opt.defname, optionKeywords)} ${optionValue(opt) ? 'TRUE' : 'FALSE'}`
      );
      output.push('WITH', withOptions.join(', '));
    }

    if (node.grantor) {
      output.push('GRANTED BY', this.RoleSpec(node.grantor, context));
    }

    if (!node.is_grant && node.behavior === 'DROP_CASCADE') {
      output.push('CASCADE');
    }

    return output.join(' ');
  }

  SecLabelStmt(node: t.SecLabelStmt, context: DeparserContext): string {
    const output: string[] = ['SECURITY LABEL'];

    if (node.provider) {
      output.push('FOR', QuoteUtils.quoteIdentifier(node.provider));
    }

    output.push('ON');

    if (node.objtype) {
      output.push(this.getObjectTypeKeyword(node.objtype));
    }

    if (node.object) {
      // Qualified names arrive as a List of String nodes and must be
      // dot-joined (visiting the List directly would comma-join them).
      if (typeof node.object === 'object' && 'List' in node.object) {
        const list = node.object.List as t.List;
        const objectParts = ListUtils.unwrapList(list.items)
          .map(item => this.visit(item, context));
        output.push(objectParts.join('.'));
      } else {
        output.push(this.visit(node.object, context));
      }
    }

    output.push('IS');

    if (node.label) {
      output.push(QuoteUtils.escape(node.label));
    } else {
      output.push('NULL');
    }

    return output.join(' ');
  }

  AlterDefaultPrivilegesStmt(node: t.AlterDefaultPrivilegesStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER DEFAULT PRIVILEGES'];

    if (node.options && node.options.length > 0) {
      const options = ListUtils.unwrapList(node.options);
      for (const option of options) {
        const optionData = this.getNodeData(option);
        if (optionData.defname === 'schemas') {
          output.push('IN SCHEMA');
          if (optionData.arg) {
            const schemas = ListUtils.unwrapList(optionData.arg)
              .map(schema => this.visit(schema, context))
              .join(', ');
            output.push(schemas);
          }
        } else if (optionData.defname === 'roles') {
          output.push('FOR ROLE');
          if (optionData.arg) {
            const roles = ListUtils.unwrapList(optionData.arg)
              .map(role => this.visit(role, context))
              .join(', ');
            output.push(roles);
          }
        } else {
          throw new Error('Invalid default privileges option');
        }
      }
    }

    if (node.action) {
      const actionStr = this.GrantStmt(node.action, context);
      if (context.isPretty()) {
        return output.join(' ') + context.newline() + context.indent(actionStr);
      } else {
        output.push(actionStr);
      }
    }

    return output.join(' ');
  }

  AccessPriv(node: t.AccessPriv, context: DeparserContext): string {
    const output: string[] = [];

    if (node.priv_name) {
      output.push(QuoteUtils.keywordOrIdentifier(node.priv_name, ['select', 'references', 'create', 'alter system']));
    } else {
      output.push('ALL');
    }

    if (node.cols && node.cols.length > 0) {
      output.push('(');
      const colContext = context.spawn('AccessPriv');
      const columns = ListUtils.unwrapList(node.cols).map(col => this.visit(col, colContext));
      output.push(columns.join(', '));
      output.push(')');
    }

    return output.join(' ');
  }

  AlterDatabaseSetStmt(node: t.AlterDatabaseSetStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'DATABASE'];

    if (node.dbname) {
      output.push(QuoteUtils.quoteIdentifier(node.dbname));
    }

    if (node.setstmt) {
      const setClause = this.VariableSetStmt(node.setstmt, context);
      output.push(setClause);
    }

    return output.join(' ');
  }

  DeclareCursorStmt(node: t.DeclareCursorStmt, context: DeparserContext): string {
    const output: string[] = ['DECLARE'];

    if (node.portalname) {
      output.push(QuoteUtils.quoteIdentifier(node.portalname));
    }

    // Handle cursor options before CURSOR keyword
    const cursorOptions: string[] = [];
    if (node.options) {

      if (node.options & 2) {
        cursorOptions.push('SCROLL');
      } else if (node.options & 4) {
        cursorOptions.push('NO SCROLL');
      }

      // Handle other cursor options
      if (node.options & 1) cursorOptions.push('BINARY');
      if (node.options & 8) cursorOptions.push('INSENSITIVE');
    }

    if (cursorOptions.length > 0) {
      output.push(...cursorOptions);
    }

    output.push('CURSOR');

    // Handle WITH HOLD after CURSOR keyword (0x0020 = 32)
    if (node.options && (node.options & 32)) {
      output.push('WITH HOLD');
    }

    output.push('FOR');

    if (node.query) {
      output.push(this.visit(node.query, context));
    }

    return output.join(' ');
  }

  AlterObjectSchemaStmt(node: t.AlterObjectSchemaStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER'];

    output.push(this.getObjectTypeKeyword(node.objectType));

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    if (node.relation && (node.objectType === 'OBJECT_TABLE' || node.objectType === 'OBJECT_FOREIGN_TABLE' || node.objectType === 'OBJECT_MATVIEW')) {
      output.push(this.RangeVar(node.relation, context));
    } else if (node.object) {
      const items = 'List' in node.object ? ListUtils.unwrapList(node.object) : [];
      if (node.objectType === 'OBJECT_OPCLASS' || node.objectType === 'OBJECT_OPFAMILY') {
        output.push(this.accessMethodObjectName(node.object, context));
      } else if (SCHEMA_QUALIFIED_OBJECT_TYPES.includes(node.objectType) && items.length === 2) {
        output.push(QuoteUtils.quoteQualifiedIdentifier(nameOf(items[0]), nameOf(items[1])));
      } else {
        output.push(this.visit(node.object, context));
      }
    }

    output.push('SET SCHEMA');

    if (node.newschema) {
      output.push(QuoteUtils.quoteIdentifier(node.newschema));
    }

    return output.join(' ');
  }

  AlterRoleSetStmt(node: t.AlterRoleSetStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'ROLE'];

    if (node.role) {
      output.push(this.RoleSpec(node.role, context));
    } else {
      output.push('ALL');
    }

    if (node.database) {
      output.push('IN DATABASE');
      output.push(QuoteUtils.quoteIdentifier(node.database));
    }

    if (node.setstmt) {
      if (node.setstmt.kind === 'VAR_RESET') {
        output.push('RESET');
        if (node.setstmt.name) {
          output.push(QuoteUtils.quoteIdentifier(node.setstmt.name));
        }
      } else {
        output.push('SET');
        if (node.setstmt.name) {
          output.push(QuoteUtils.quoteIdentifier(node.setstmt.name));
        }

        if (node.setstmt.args && node.setstmt.args.length > 0) {
          output.push('TO');
          const args = ListUtils.unwrapList(node.setstmt.args)
            .map(arg => this.visit(arg, context))
            .join(', ');
          output.push(args);
        }
      }
    }

    return output.join(' ');
  }
}
