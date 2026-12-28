import { QuoteUtils } from '@pgsql/quotes';
import * as t from '@pgsql/types';

import { ListUtils } from '../utils/list-utils';
import { namesOf } from '../utils/node-utils';
import { DeparserContext } from './base';
import { TableVisitors } from './tables';

// CREATE and ALTER for functions, types, roles, extensions, foreign data and other objects
export abstract class ObjectVisitors extends TableVisitors {
  CreateSchemaStmt(node: t.CreateSchemaStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE SCHEMA'];

    if (node.if_not_exists) {
      output.push('IF NOT EXISTS');
    }

    if (node.schemaname) {
      output.push(QuoteUtils.quoteIdentifier(node.schemaname));
    }

    if (node.authrole) {
      output.push('AUTHORIZATION');
      output.push(this.RoleSpec(node.authrole, context));
    }

    if (node.schemaElts && node.schemaElts.length > 0) {
      const elements = ListUtils.unwrapList(node.schemaElts)
        .map(element => this.visit(element, context))
        .join(' ');
      output.push(elements);
    }

    return output.join(' ');
  }

  CreateFunctionStmt(node: t.CreateFunctionStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.replace) {
      output.push('OR REPLACE');
    }

    if (node.is_procedure) {
      output.push('PROCEDURE');
    } else {
      output.push('FUNCTION');
    }

    if (node.funcname && node.funcname.length > 0) {
      const funcName = QuoteUtils.quoteDottedName(namesOf(node.funcname));

      if (node.parameters && node.parameters.length > 0) {
        const params = node.parameters
          .filter((param: any) => {
            const paramData = this.getNodeData(param);
            return paramData.mode !== 'FUNC_PARAM_TABLE';
          })
          .map((param: any) => this.visit(param, context));

        if (params.length > 0) {
          if (context.isPretty()) {
            const formattedParams = params.map(p => context.indent(p)).join(',' + context.newline());
            output.push(funcName + '(' + context.newline() + formattedParams + context.newline() + ')');
          } else {
            output.push(funcName + '(' + params.join(', ') + ')');
          }
        } else {
          output.push(funcName + '()');
        }
      } else {
        output.push(funcName + '()');
      }
    }

    const hasTableParams = node.parameters && node.parameters.some((param: any) => {
      const paramData = this.getNodeData(param);
      return paramData.mode === 'FUNC_PARAM_TABLE';
    });

    if (hasTableParams) {
      const tableParams = node.parameters
        .filter((param: any) => {
          const paramData = this.getNodeData(param);
          return paramData.mode === 'FUNC_PARAM_TABLE';
        })
        .map((param: any) => this.visit(param, context));
      if (context.isPretty()) {
        const formattedTableParams = tableParams.map(p => context.indent(p)).join(',' + context.newline());
        output.push('RETURNS TABLE (' + context.newline() + formattedTableParams + context.newline() + ')');
      } else {
        output.push('RETURNS TABLE (');
        output.push(tableParams.join(', '));
        output.push(')');
      }
    } else if (node.returnType) {
      output.push('RETURNS');
      output.push(this.TypeName(node.returnType as any, context));
    }

    if (node.options && node.options.length > 0) {
      const funcContext = context.spawn('CreateFunctionStmt');
      const options = node.options.map((opt: any) => this.visit(opt, funcContext));
      output.push(...options);
    }

    if (node.sql_body) {
      const bodyType = this.getNodeType(node.sql_body);
      if (bodyType === 'ReturnStmt') {
        output.push(this.visit(node.sql_body, context));
      } else {
        output.push('BEGIN ATOMIC');

        // Handle List of statements in sql_body
        if (bodyType === 'List') {
          const statements = ListUtils.unwrapList(node.sql_body);
          if (statements.length === 0 || (statements.length === 1 && Object.keys(statements[0]).length === 0)) {
            // empty body: nothing to emit
          } else {
            // Handle nested List structure in BEGIN ATOMIC blocks
            let actualStatements = statements;
            if (statements.length === 1 && statements[0].List) {
              actualStatements = ListUtils.unwrapList(statements[0]);
            }

            const stmtStrings = actualStatements
              .filter(stmt => stmt && Object.keys(stmt).length > 0) // Filter out empty objects
              .map(stmt => {
                const stmtSql = this.visit(stmt, context);
                return stmtSql.endsWith(';') ? stmtSql : stmtSql + ';';
              });
            if (stmtStrings.length > 0) {
              output.push(stmtStrings.join(' '));
            }
          }
        }else {
          const bodyStmt = this.visit(node.sql_body, context);
          if (bodyStmt && !bodyStmt.endsWith(';')) {
            output.push(bodyStmt + ';');
          } else {
            output.push(bodyStmt);
          }
        }

        output.push('END');
      }
    }

    return output.join(' ');
  }

  FunctionParameter(node: t.FunctionParameter, context: DeparserContext): string {
    const output: string[] = [];

    if (node.mode) {
      switch (node.mode) {
      case 'FUNC_PARAM_IN':
        output.push('IN');
        break;
      case 'FUNC_PARAM_OUT':
        output.push('OUT');
        break;
      case 'FUNC_PARAM_INOUT':
        output.push('INOUT');
        break;
      case 'FUNC_PARAM_VARIADIC':
        output.push('VARIADIC');
        break;
      }
    }

    if (node.name) {
      output.push(node.argType
        ? QuoteUtils.quoteIdentifierBeforeType(node.name)
        : QuoteUtils.quoteIdentifier(node.name));
    }

    if (node.argType) {
      output.push(this.TypeName(node.argType as any, context));
    }

    if (node.defexpr) {
      output.push('DEFAULT');
      output.push(this.visit(node.defexpr, context));
    }

    return output.join(' ');
  }

  CreateEnumStmt(node: t.CreateEnumStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'TYPE'];

    if (node.typeName) {
      const typeName = ListUtils.unwrapList(node.typeName)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(typeName);
    }

    output.push('AS', 'ENUM');

    if (node.vals && node.vals.length > 0) {
      const enumContext = context.spawn('CreateEnumStmt', { isEnumValue: true });
      const values = ListUtils.unwrapList(node.vals)
        .map(val => this.visit(val, enumContext))
        .join(', ');
      output.push(`(${values})`);
    } else {
      output.push('()');
    }

    return output.join(' ');
  }

  CreateDomainStmt(node: t.CreateDomainStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'DOMAIN'];

    if (node.domainname) {
      const domainName = ListUtils.unwrapList(node.domainname)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(domainName);
    }

    if (node.typeName) {
      output.push('AS');
      output.push(this.TypeName(node.typeName, context));
    }

    if (node.collClause) {
      output.push(this.CollateClause(node.collClause, context));
    }

    if (node.constraints) {
      const constraints = ListUtils.unwrapList(node.constraints)
        .map(constraint => this.visit(constraint, context))
        .join(' ');
      if (constraints) {
        output.push(constraints);
      }
    }

    return output.join(' ');
  }

  CreateRoleStmt(node: t.CreateRoleStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.stmt_type === 'ROLESTMT_ROLE') {
      output.push('ROLE');
    } else if (node.stmt_type === 'ROLESTMT_USER') {
      output.push('USER');
    } else if (node.stmt_type === 'ROLESTMT_GROUP') {
      output.push('GROUP');
    } else {
      output.push('ROLE');
    }

    if (node.role) {
      const roleName = QuoteUtils.quoteIdentifier(node.role);
      output.push(roleName);
    }

    if (node.options) {
      const options = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, context.spawn('CreateRoleStmt')))
        .join(' ');
      if (options) {
        output.push('WITH');
        output.push(options);
      }
    }

    return output.join(' ');
  }

  CreateTableSpaceStmt(node: t.CreateTableSpaceStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'TABLESPACE'];

    if (node.tablespacename) {
      output.push(QuoteUtils.quoteIdentifier(node.tablespacename));
    }

    if (node.owner) {
      output.push('OWNER');
      output.push(this.RoleSpec(node.owner, context));
    }

    if (node.location) {
      output.push('LOCATION');
      output.push(QuoteUtils.escape(node.location));
    }

    if (node.options?.length) {
      output.push('WITH', this.deparseRelOptions(node.options, context));
    }

    return output.join(' ');
  }

  DropTableSpaceStmt(node: t.DropTableSpaceStmt, context: DeparserContext): string {
    const output: string[] = ['DROP', 'TABLESPACE'];

    if (node.missing_ok) {
      output.push('IF', 'EXISTS');
    }

    if (node.tablespacename) {
      output.push(QuoteUtils.quoteIdentifier(node.tablespacename));
    }

    return output.join(' ');
  }

  AlterTableSpaceOptionsStmt(node: t.AlterTableSpaceOptionsStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'TABLESPACE'];

    if (node.tablespacename) {
      output.push(QuoteUtils.quoteIdentifier(node.tablespacename));
    }

    if (node.isReset) {
      output.push('RESET');
    } else {
      output.push('SET');
    }

    if (node.options?.length) {
      output.push(this.deparseRelOptions(node.options, context));
    }

    return output.join(' ');
  }

  CreateExtensionStmt(node: t.CreateExtensionStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'EXTENSION'];

    if (node.if_not_exists) {
      output.push('IF', 'NOT', 'EXISTS');
    }

    if (node.extname) {
      output.push(QuoteUtils.quoteIdentifier(node.extname));
    }

    if (node.options && node.options.length > 0) {
      const extContext = context.spawn('CreateExtensionStmt');
      const options = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, extContext))
        .join(' ');
      output.push(options);
    }

    return output.join(' ');
  }

  AlterExtensionStmt(node: t.AlterExtensionStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'EXTENSION'];

    if (node.extname) {
      output.push(QuoteUtils.quoteIdentifier(node.extname));
    }

    output.push('UPDATE');

    if (node.options && node.options.length > 0) {
      const extContext = context.spawn('AlterExtensionStmt');
      const options = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, extContext))
        .join(' ');
      output.push(options);
    }

    return output.join(' ');
  }

  AlterExtensionContentsStmt(node: t.AlterExtensionContentsStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'EXTENSION'];

    if (node.extname) {
      output.push(QuoteUtils.quoteIdentifier(node.extname));
    }

    // Handle action: 1 = ADD, -1 = DROP
    if (node.action === 1) {
      output.push('ADD');
    } else if (node.action === -1) {
      output.push('DROP');
    }

    // Add object type keyword
    if (node.objtype) {
      output.push(this.getObjectTypeKeyword(node.objtype));
    }

    // Add the object itself
    if (node.object) {
      output.push(this.visit(node.object, context));
    }

    return output.join(' ');
  }

  CreateFdwStmt(node: t.CreateFdwStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'FOREIGN', 'DATA', 'WRAPPER'];

    if (node.fdwname) {
      output.push(QuoteUtils.quoteIdentifier(node.fdwname));
    }

    if (node.func_options && node.func_options.length > 0) {
      const fdwContext = context.spawn('CreateFdwStmt');
      const funcOptions = ListUtils.unwrapList(node.func_options)
        .map(option => this.visit(option, fdwContext))
        .join(' ');
      output.push(funcOptions);
    }

    if (node.options && node.options.length > 0) {
      output.push('OPTIONS');
      const fdwContext = context.spawn('CreateFdwStmt');
      const options = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, fdwContext))
        .join(', ');
      output.push(`(${options})`);
    }

    return output.join(' ');
  }

  AlterCollationStmt(node: t.AlterCollationStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'COLLATION'];

    if (node.collname && node.collname.length > 0) {
      const collationName = ListUtils.unwrapList(node.collname)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(collationName);
    }

    output.push('REFRESH', 'VERSION');

    return output.join(' ');
  }

  AlterDomainStmt(node: t.AlterDomainStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'DOMAIN'];

    if (node.typeName && node.typeName.length > 0) {
      const domainName = ListUtils.unwrapList(node.typeName)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(domainName);
    }

    if (node.subtype) {
      switch (node.subtype) {
      case 'AT_SetNotNull':
        output.push('SET', 'NOT', 'NULL');
        break;
      case 'AT_DropNotNull':
        output.push('DROP', 'NOT', 'NULL');
        break;
      case 'AT_SetDefault':
        output.push('SET', 'DEFAULT');
        if (node.def) {
          output.push(this.visit(node.def, context));
        }
        break;
      case 'AT_DropDefault':
        output.push('DROP', 'DEFAULT');
        break;
      case 'AT_AddConstraint':
        output.push('ADD');
        if (node.def) {
          // Pass domain context to avoid adding constraint names for domain constraints
          const domainContext = context.spawn('CreateDomainStmt', { isDomainConstraint: true });
          output.push(this.visit(node.def, domainContext));
        }
        break;
      case 'AT_DropConstraint':
        output.push('DROP', 'CONSTRAINT');
        if (node.missing_ok) {
          output.push('IF', 'EXISTS');
        }
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        if (node.behavior === 'DROP_CASCADE') {
          output.push('CASCADE');
        }
        break;
      case 'AT_ValidateConstraint':
        output.push('VALIDATE', 'CONSTRAINT');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'C':
        output.push('ADD');
        if (node.def) {
          // Pass domain context to avoid adding constraint names for domain constraints
          const domainContext = context.spawn('CreateDomainStmt', { isDomainConstraint: true });
          output.push(this.visit(node.def, domainContext));
        }
        break;
      case 'X':
        output.push('DROP', 'CONSTRAINT');
        if (node.missing_ok) {
          output.push('IF', 'EXISTS');
        }
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        if (node.behavior === 'DROP_CASCADE') {
          output.push('CASCADE');
        }
        break;
      case 'V':
        output.push('VALIDATE', 'CONSTRAINT');
        if (node.name) {
          output.push(QuoteUtils.quoteIdentifier(node.name));
        }
        break;
      case 'O':
        output.push('SET', 'NOT', 'NULL');
        break;
      case 'N':
        output.push('DROP', 'NOT', 'NULL');
        break;
      case 'T':
        if (node.def) {
          output.push('SET', 'DEFAULT');
          output.push(this.visit(node.def, context));
        } else {
          output.push('DROP', 'DEFAULT');
        }
        break;
      default:
        throw new Error(`Unsupported AlterDomainStmt subtype: ${node.subtype}`);
      }
    }

    return output.join(' ');
  }

  CreateUserMappingStmt(node: t.CreateUserMappingStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.if_not_exists) {
      output.push('IF', 'NOT', 'EXISTS');
    }

    output.push('USER', 'MAPPING');

    output.push('FOR');

    if (node.user) {
      output.push(this.RoleSpec(node.user, context));
    } else {
      output.push('CURRENT_USER');
    }

    output.push('SERVER');

    if (node.servername) {
      output.push(QuoteUtils.quoteIdentifier(node.servername));
    }

    if (node.options && node.options.length > 0) {
      output.push('OPTIONS');
      const userMappingContext = context.spawn('CreateUserMappingStmt');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, userMappingContext));
      output.push(`(${options.join(', ')})`);
    }

    return output.join(' ');
  }

  CreatePublicationStmt(node: t.CreatePublicationStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'PUBLICATION'];

    if (node.pubname) {
      output.push(QuoteUtils.quoteIdentifier(node.pubname));
    }

    if (node.pubobjects && node.pubobjects.length > 0) {
      output.push('FOR');
      const tables = ListUtils.unwrapList(node.pubobjects).map(table => this.visit(table, context));
      output.push(tables.join(', '));
    } else if (node.for_all_tables) {
      output.push('FOR', 'ALL', 'TABLES');
    }

    if (node.options && node.options.length > 0) {
      output.push('WITH');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, context));
      output.push(`(${options.join(', ')})`);
    }

    return output.join(' ');
  }

  CreateSubscriptionStmt(node: t.CreateSubscriptionStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'SUBSCRIPTION'];

    if (node.subname) {
      output.push(QuoteUtils.quoteIdentifier(node.subname));
    }

    output.push('CONNECTION');

    if (node.conninfo) {
      output.push(QuoteUtils.escape(node.conninfo));
    }

    output.push('PUBLICATION');

    if (node.publication && node.publication.length > 0) {
      const publications = ListUtils.unwrapList(node.publication).map(pub => this.visit(pub, context));
      output.push(publications.join(', '));
    }

    if (node.options && node.options.length > 0) {
      output.push('WITH');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, context));
      output.push(`(${options.join(', ')})`);
    }

    return output.join(' ');
  }

  AlterPublicationStmt(node: t.AlterPublicationStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'PUBLICATION'];

    if (node.pubname) {
      output.push(QuoteUtils.quoteIdentifier(node.pubname));
    }

    const hasObjects = node.pubobjects && node.pubobjects.length > 0;

    if (hasObjects) {
      switch (node.action || 'AP_AddObjects') {
      case 'AP_AddObjects':
        output.push('ADD');
        break;
      case 'AP_DropObjects':
        output.push('DROP');
        break;
      case 'AP_SetObjects':
        output.push('SET');
        break;
      default:
        throw new Error(`Unsupported AlterPublicationStmt action: ${node.action}`);
      }
      const objects = ListUtils.unwrapList(node.pubobjects).map(obj => this.visit(obj, context));
      output.push(objects.join(', '));
    } else if (node.options && node.options.length > 0) {
      output.push('SET');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, context));
      output.push(`(${options.join(', ')})`);
    }

    return output.join(' ');
  }

  AlterSubscriptionStmt(node: t.AlterSubscriptionStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'SUBSCRIPTION'];

    if (node.subname) {
      output.push(QuoteUtils.quoteIdentifier(node.subname));
    }

    const options = node.options && node.options.length > 0
      ? `(${ListUtils.unwrapList(node.options).map(opt => this.visit(opt, context)).join(', ')})`
      : null;
    const publications = node.publication && node.publication.length > 0
      ? ListUtils.unwrapList(node.publication).map(pub => this.visit(pub, context)).join(', ')
      : null;

    {
      switch (node.kind || 'ALTER_SUBSCRIPTION_OPTIONS') {
      case 'ALTER_SUBSCRIPTION_OPTIONS':
        output.push('SET');
        if (options) output.push(options);
        break;
      case 'ALTER_SUBSCRIPTION_CONNECTION':
        output.push('CONNECTION');
        if (node.conninfo) {
          output.push(QuoteUtils.escape(node.conninfo));
        }
        break;
      case 'ALTER_SUBSCRIPTION_SET_PUBLICATION':
        output.push('SET PUBLICATION');
        if (publications) output.push(publications);
        if (options) output.push('WITH', options);
        break;
      case 'ALTER_SUBSCRIPTION_ADD_PUBLICATION':
        output.push('ADD PUBLICATION');
        if (publications) output.push(publications);
        if (options) output.push('WITH', options);
        break;
      case 'ALTER_SUBSCRIPTION_DROP_PUBLICATION':
        output.push('DROP PUBLICATION');
        if (publications) output.push(publications);
        if (options) output.push('WITH', options);
        break;
      case 'ALTER_SUBSCRIPTION_REFRESH':
        output.push('REFRESH PUBLICATION');
        if (options) output.push('WITH', options);
        break;
      case 'ALTER_SUBSCRIPTION_ENABLED': {
        const enabled = ListUtils.unwrapList(node.options).find(opt => opt.DefElem?.defname === 'enabled');
        const arg = enabled?.DefElem?.arg;
        const isEnabled = arg?.Boolean ? arg.Boolean.boolval !== false : true;
        output.push(isEnabled ? 'ENABLE' : 'DISABLE');
        break;
      }
      case 'ALTER_SUBSCRIPTION_SKIP':
        output.push('SKIP');
        if (options) output.push(options);
        break;
      default:
        throw new Error(`Unsupported AlterSubscriptionStmt kind: ${node.kind}`);
      }
    }

    return output.join(' ');
  }

  DropSubscriptionStmt(node: t.DropSubscriptionStmt, context: DeparserContext): string {
    const output: string[] = ['DROP', 'SUBSCRIPTION'];

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    if (node.subname) {
      output.push(QuoteUtils.quoteIdentifier(node.subname));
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

  InlineCodeBlock(node: t.InlineCodeBlock, context: DeparserContext): string {
    if (node.source_text) {
      const delimiter = this.getFunctionDelimiter(node.source_text);
      return `${delimiter}${node.source_text}${delimiter}`;
    }
    const delimiter = this.options.functionDelimiter || '$$';
    return `${delimiter}${delimiter}`;
  }

  CallContext(node: t.CallContext, context: DeparserContext): string {
    if (node.atomic !== undefined) {
      return node.atomic ? 'ATOMIC' : 'NOT ATOMIC';
    }
    return '';
  }

  AlterTSDictionaryStmt(node: t.AlterTSDictionaryStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'TEXT', 'SEARCH', 'DICTIONARY'];

    if (node.dictname && node.dictname.length > 0) {
      const dictName = ListUtils.unwrapList(node.dictname).map(name => this.visit(name, context));
      output.push(dictName.join('.'));
    }

    if (node.options && node.options.length > 0) {
      output.push('(');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, context));
      output.push(options.join(', '));
      output.push(')');
    }

    return output.join(' ');
  }

  AlterTSConfigurationStmt(node: t.AlterTSConfigurationStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'TEXT', 'SEARCH', 'CONFIGURATION'];

    if (node.cfgname && node.cfgname.length > 0) {
      const cfgName = ListUtils.unwrapList(node.cfgname).map(name => this.visit(name, context));
      output.push(cfgName.join('.'));
    }

    if (node.kind) {
      switch (node.kind) {
      case 'ALTER_TSCONFIG_ADD_MAPPING':
        output.push('ADD', 'MAPPING', 'FOR');
        if (node.tokentype && node.tokentype.length > 0) {
          const tokenTypes = ListUtils.unwrapList(node.tokentype).map(token => this.visit(token, context));
          output.push(tokenTypes.join(', '));
        }
        if (node.dicts && node.dicts.length > 0) {
          output.push('WITH');
          const dictNames = ListUtils.unwrapList(node.dicts).map(dict => {
            if (dict.List && dict.List.items) {
              return ListUtils.unwrapList(dict.List.items).map(item => this.visit(item, context)).join('.');
            }
            return this.visit(dict, context);
          });
          output.push(dictNames.join(', '));
        }
        break;
      case 'ALTER_TSCONFIG_ALTER_MAPPING_FOR_TOKEN':
        output.push('ALTER', 'MAPPING', 'FOR');
        if (node.tokentype && node.tokentype.length > 0) {
          const tokenTypes = ListUtils.unwrapList(node.tokentype).map(token => this.visit(token, context));
          output.push(tokenTypes.join(', '));
        }
        if (node.dicts && node.dicts.length > 0) {
          output.push('WITH');
          const dictNames = ListUtils.unwrapList(node.dicts).map(dict => {
            if (dict.List && dict.List.items) {
              return ListUtils.unwrapList(dict.List.items).map(item => this.visit(item, context)).join('.');
            }
            return this.visit(dict, context);
          });
          output.push(dictNames.join(', '));
        }
        break;
      case 'ALTER_TSCONFIG_REPLACE_DICT':
        output.push('ALTER', 'MAPPING', 'REPLACE');
        if (node.dicts && node.dicts.length >= 2) {
          const dictNames = ListUtils.unwrapList(node.dicts).map(dict => {
            if (dict.List && dict.List.items) {
              return ListUtils.unwrapList(dict.List.items).map(item => this.visit(item, context)).join('.');
            }
            return this.visit(dict, context);
          });
          output.push(dictNames[0], 'WITH', dictNames.slice(1).join(', '));
        }
        break;
      case 'ALTER_TSCONFIG_REPLACE_DICT_FOR_TOKEN':
        output.push('ALTER', 'MAPPING', 'FOR');
        if (node.tokentype && node.tokentype.length > 0) {
          const tokenTypes = ListUtils.unwrapList(node.tokentype).map(token => this.visit(token, context));
          output.push(tokenTypes.join(', '));
        }
        if (node.dicts && node.dicts.length >= 2) {
          output.push('REPLACE');
          const dictNames = ListUtils.unwrapList(node.dicts).map(dict => {
            if (dict.List && dict.List.items) {
              return ListUtils.unwrapList(dict.List.items).map(item => this.visit(item, context)).join('.');
            }
            return this.visit(dict, context);
          });
          output.push(dictNames[0], 'WITH', dictNames.slice(1).join(', '));
        }
        break;
      case 'ALTER_TSCONFIG_DROP_MAPPING':
        output.push('DROP', 'MAPPING', 'FOR');
        if (node.tokentype && node.tokentype.length > 0) {
          const tokenTypes = ListUtils.unwrapList(node.tokentype).map(token => this.visit(token, context));
          output.push(tokenTypes.join(', '));
        }
        break;
      default:
        throw new Error(`Unsupported AlterTSConfigurationStmt kind: ${node.kind}`);
      }
    }

    return output.join(' ');
  }

  AlterOperatorStmt(node: t.AlterOperatorStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'OPERATOR'];

    if (node.opername) {
      output.push(this.ObjectWithArgs(node.opername, context));
    }

    output.push('SET');

    if (node.options && node.options.length > 0) {
      const alterOpContext = context.spawn('AlterOperatorStmt');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, alterOpContext));
      output.push(`(${options.join(', ')})`);
    }

    return output.join(' ');
  }

  AlterFdwStmt(node: t.AlterFdwStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'FOREIGN', 'DATA', 'WRAPPER'];

    if (node.fdwname) {
      output.push(QuoteUtils.quoteIdentifier(node.fdwname));
    }

    if (node.func_options && node.func_options.length > 0) {
      const fdwContext = context.spawn('AlterFdwStmt');
      const funcOptions = ListUtils.unwrapList(node.func_options).map(opt => this.visit(opt, fdwContext));
      output.push(funcOptions.join(' '));
    }

    if (node.options && node.options.length > 0) {
      output.push('OPTIONS');
      const fdwContext = context.spawn('AlterFdwStmt');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, fdwContext));
      output.push(`(${options.join(', ')})`);
    }

    return output.join(' ');
  }

  CreateForeignServerStmt(node: t.CreateForeignServerStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'SERVER'];

    if (node.if_not_exists) {
      output.push('IF', 'NOT', 'EXISTS');
    }

    if (node.servername) {
      output.push(QuoteUtils.quoteIdentifier(node.servername));
    }

    if (node.servertype) {
      output.push('TYPE', QuoteUtils.escape(node.servertype));
    }

    if (node.version) {
      output.push('VERSION', QuoteUtils.escape(node.version));
    }

    if (node.fdwname) {
      output.push('FOREIGN', 'DATA', 'WRAPPER', QuoteUtils.quoteIdentifier(node.fdwname));
    }

    if (node.options && node.options.length > 0) {
      output.push('OPTIONS');
      output.push('(');
      const optionsContext = context.spawn('CreateForeignServerStmt');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, optionsContext));
      output.push(options.join(', '));
      output.push(')');
    }

    return output.join(' ');
  }

  AlterForeignServerStmt(node: t.AlterForeignServerStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'SERVER'];

    if (node.servername) {
      output.push(QuoteUtils.quoteIdentifier(node.servername));
    }

    if (node.version) {
      output.push('VERSION', QuoteUtils.escape(node.version));
    }

    if (node.options && node.options.length > 0) {
      output.push('OPTIONS');
      output.push('(');
      const optionsContext = context.spawn('AlterForeignServerStmt');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, optionsContext));
      output.push(options.join(', '));
      output.push(')');
    }

    return output.join(' ');
  }

  AlterUserMappingStmt(node: t.AlterUserMappingStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'USER', 'MAPPING', 'FOR'];

    if (node.user) {
      output.push(this.RoleSpec(node.user, context));
    } else {
      output.push('CURRENT_USER');
    }

    output.push('SERVER');

    if (node.servername) {
      output.push(QuoteUtils.quoteIdentifier(node.servername));
    }

    if (node.options && node.options.length > 0) {
      output.push('OPTIONS');
      const userMappingContext = context.spawn('AlterUserMappingStmt');
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, userMappingContext));
      output.push(`(${options.join(', ')})`);
    }

    return output.join(' ');
  }

  DropUserMappingStmt(node: t.DropUserMappingStmt, context: DeparserContext): string {
    const output: string[] = ['DROP', 'USER', 'MAPPING'];

    if (node.missing_ok) {
      output.push('IF', 'EXISTS');
    }

    output.push('FOR');

    if (node.user) {
      output.push(this.RoleSpec(node.user, context));
    } else {
      output.push('CURRENT_USER');
    }

    output.push('SERVER');

    if (node.servername) {
      output.push(QuoteUtils.quoteIdentifier(node.servername));
    }

    return output.join(' ');
  }

  CreatedbStmt(node: t.CreatedbStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE DATABASE'];

    if (!node.dbname) {
      throw new Error('CreatedbStmt requires dbname');
    }

    output.push(QuoteUtils.quoteIdentifier(node.dbname));

    if (node.options && node.options.length > 0) {
      const options = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, context))
        .join(' ');
      output.push('WITH', options);
    }

    return output.join(' ');
  }

  DropdbStmt(node: t.DropdbStmt, context: DeparserContext): string {
    const output: string[] = ['DROP DATABASE'];

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    if (!node.dbname) {
      throw new Error('DropdbStmt requires dbname');
    }

    output.push(QuoteUtils.quoteIdentifier(node.dbname));

    if (node.options && node.options.length > 0) {
      const options = ListUtils.unwrapList(node.options)
        .map(option => this.visit(option, context))
        .join(' ');
      output.push('WITH', options);
    }

    return output.join(' ');
  }

  CreateConversionStmt(node: t.CreateConversionStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.def) {
      output.push('DEFAULT');
    }

    output.push('CONVERSION');

    if (node.conversion_name && node.conversion_name.length > 0) {
      const conversionName = ListUtils.unwrapList(node.conversion_name)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(conversionName);
    }

    if (node.for_encoding_name) {
      output.push('FOR', QuoteUtils.escape(node.for_encoding_name));
    }

    if (node.to_encoding_name) {
      output.push('TO', QuoteUtils.escape(node.to_encoding_name));
    }

    if (node.func_name && node.func_name.length > 0) {
      output.push('FROM');
      const funcName = ListUtils.unwrapList(node.func_name)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(funcName);
    }

    return output.join(' ');
  }

  CreateCastStmt(node: t.CreateCastStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE CAST'];

    output.push('(');
    if (node.sourcetype) {
      output.push(this.TypeName(node.sourcetype, context));
    }
    output.push('AS');
    if (node.targettype) {
      output.push(this.TypeName(node.targettype, context));
    }
    output.push(')');

    if (node.func) {
      output.push('WITH FUNCTION');
      output.push(this.ObjectWithArgs(node.func, context));
    } else if (node.inout) {
      output.push('WITH INOUT');
    } else {
      output.push('WITHOUT FUNCTION');
    }

    if (node.context) {
      switch (node.context) {
      case 'COERCION_IMPLICIT':
        output.push('AS IMPLICIT');
        break;
      case 'COERCION_ASSIGNMENT':
        output.push('AS ASSIGNMENT');
        break;
      case 'COERCION_EXPLICIT':
        break;
      default:
        throw new Error(`Unsupported CreateCastStmt context: ${node.context}`);
      }
    }else if (node.context === 'COERCION_ASSIGNMENT') {
      output.push('AS ASSIGNMENT');
    }

    return output.join(' ');
  }

  CreatePLangStmt(node: t.CreatePLangStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.replace) {
      output.push('OR REPLACE');
    }

    if (node.pltrusted) {
      output.push('TRUSTED');
    }

    output.push('LANGUAGE');

    if (node.plname) {
      output.push(QuoteUtils.quoteIdentifier(node.plname));
    }

    if (node.plhandler && node.plhandler.length > 0) {
      output.push('HANDLER');
      const handlerName = ListUtils.unwrapList(node.plhandler)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(handlerName);
    }

    if (node.plinline && node.plinline.length > 0) {
      output.push('INLINE');
      const inlineName = ListUtils.unwrapList(node.plinline)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(inlineName);
    }

    if (node.plvalidator && node.plvalidator.length > 0) {
      output.push('VALIDATOR');
      const validatorName = ListUtils.unwrapList(node.plvalidator)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(validatorName);
    }

    return output.join(' ');
  }

  CreateTransformStmt(node: t.CreateTransformStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE'];

    if (node.replace) {
      output.push('OR REPLACE');
    }

    output.push('TRANSFORM FOR');

    if (node.type_name) {
      output.push(this.TypeName(node.type_name, context));
    }

    output.push('LANGUAGE');

    if (node.lang) {
      output.push(QuoteUtils.quoteIdentifier(node.lang));
    }

    output.push('(');

    const transforms: string[] = [];
    if (node.fromsql) {
      // Handle ObjectWithArgs directly to avoid visitor routing issues
      const fromSqlName = this.ObjectWithArgs(node.fromsql as any, context);
      transforms.push(`FROM SQL WITH FUNCTION ${fromSqlName}`);
    }

    if (node.tosql) {
      // Handle ObjectWithArgs directly to avoid visitor routing issues
      const toSqlName = this.ObjectWithArgs(node.tosql as any, context);
      transforms.push(`TO SQL WITH FUNCTION ${toSqlName}`);
    }

    output.push(transforms.join(', '));
    output.push(')');

    return output.join(' ');
  }

  CreateEventTrigStmt(node: t.CreateEventTrigStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE EVENT TRIGGER'];

    if (node.trigname) {
      output.push(QuoteUtils.quoteIdentifier(node.trigname));
    }

    output.push('ON');

    if (node.eventname) {
      output.push(QuoteUtils.quoteIdentifier(node.eventname));
    }

    if (node.whenclause && node.whenclause.length > 0) {
      output.push('WHEN');
      const eventTriggerContext = context.spawn('CreateEventTrigStmt');
      const conditions = ListUtils.unwrapList(node.whenclause)
        .map(condition => this.visit(condition, eventTriggerContext))
        .join(' AND ');
      output.push(conditions);
    }

    output.push('EXECUTE');

    if (node.funcname && node.funcname.length > 0) {
      const funcName = ListUtils.unwrapList(node.funcname)
        .map(name => this.visit(name, context))
        .join('.');
      output.push('PROCEDURE', funcName + '()');
    }

    return output.join(' ');
  }

  AlterEventTrigStmt(node: t.AlterEventTrigStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER EVENT TRIGGER'];

    if (node.trigname) {
      output.push(QuoteUtils.quoteIdentifier(node.trigname));
    }

    if (node.tgenabled) {
      switch (node.tgenabled) {
      case 'O':
        output.push('ENABLE');
        break;
      case 'D':
        output.push('DISABLE');
        break;
      case 'R':
        output.push('ENABLE REPLICA');
        break;
      case 'A':
        output.push('ENABLE ALWAYS');
        break;
      default:
        throw new Error(`Unsupported trigger enable state: ${node.tgenabled}`);
      }
    }

    return output.join(' ');
  }

  CreateOpClassStmt(node: t.CreateOpClassStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE OPERATOR CLASS'];

    if (node.opclassname && node.opclassname.length > 0) {
      const className = ListUtils.unwrapList(node.opclassname)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(className);
    }

    if (node.isDefault) {
      output.push('DEFAULT');
    }

    output.push('FOR TYPE');

    if (node.datatype) {
      output.push(this.TypeName(node.datatype, context));
    }

    output.push('USING');

    if (node.amname) {
      output.push(QuoteUtils.quoteIdentifier(node.amname));
    }

    if (node.opfamilyname && node.opfamilyname.length > 0) {
      output.push('FAMILY');
      const familyName = ListUtils.unwrapList(node.opfamilyname)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(familyName);
    }

    output.push('AS');

    if (node.items && node.items.length > 0) {
      const items = ListUtils.unwrapList(node.items)
        .map(item => this.visit(item, context))
        .join(', ');
      output.push(items);
    }

    return output.join(' ');
  }

  CreateOpFamilyStmt(node: t.CreateOpFamilyStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE OPERATOR FAMILY'];

    if (node.opfamilyname && node.opfamilyname.length > 0) {
      const familyName = ListUtils.unwrapList(node.opfamilyname)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(familyName);
    }

    output.push('USING');

    if (node.amname) {
      output.push(QuoteUtils.quoteIdentifier(node.amname));
    }

    return output.join(' ');
  }

  AlterOpFamilyStmt(node: t.AlterOpFamilyStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER OPERATOR FAMILY'];

    if (node.opfamilyname && node.opfamilyname.length > 0) {
      const familyName = ListUtils.unwrapList(node.opfamilyname)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(familyName);
    }

    output.push('USING');

    if (node.amname) {
      output.push(QuoteUtils.quoteIdentifier(node.amname));
    }

    if (node.isDrop) {
      output.push('DROP');
    } else {
      output.push('ADD');
    }

    if (node.items && node.items.length > 0) {
      const items = ListUtils.unwrapList(node.items)
        .map(item => this.visit(item, context))
        .join(', ');
      output.push(items);
    }

    return output.join(' ');
  }

  CreateRangeStmt(node: t.CreateRangeStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'TYPE'];

    if (node.typeName && node.typeName.length > 0) {
      const typeNameStr = ListUtils.unwrapList(node.typeName)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(typeNameStr);
    }

    output.push('AS', 'RANGE');

    if (node.params && node.params.length > 0) {
      const paramStrs = ListUtils.unwrapList(node.params).map(param => {
        const paramData = this.getNodeData(param);
        if (paramData.defname && paramData.arg) {
          const argValue = this.visit(paramData.arg, context);
          return `${QuoteUtils.quoteIdentifier(paramData.defname)} = ${argValue}`;
        }
        return this.visit(param, context);
      });
      output.push(`(${paramStrs.join(', ')})`);
    }

    return output.join(' ');
  }

  AlterEnumStmt(node: t.AlterEnumStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'TYPE'];

    if (node.typeName && node.typeName.length > 0) {
      const typeNameStr = ListUtils.unwrapList(node.typeName)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(typeNameStr);
    }

    if (node.oldVal && node.newVal) {
      const escapedOldVal = node.oldVal.replace(/'/g, "''");
      const escapedNewVal = node.newVal.replace(/'/g, "''");
      output.push('RENAME', 'VALUE', `'${escapedOldVal}'`, 'TO', `'${escapedNewVal}'`);
    } else if (node.newVal) {
      output.push('ADD', 'VALUE');
      if (node.skipIfNewValExists) {
        output.push('IF NOT EXISTS');
      }
      const escapedNewVal = node.newVal.replace(/'/g, "''");
      output.push(`'${escapedNewVal}'`);
      if (node.newValNeighbor) {
        const escapedNeighbor = node.newValNeighbor.replace(/'/g, "''");
        if (node.newValIsAfter) {
          output.push('AFTER', `'${escapedNeighbor}'`);
        } else {
          output.push('BEFORE', `'${escapedNeighbor}'`);
        }
      }
    }

    return output.join(' ');
  }

  AlterTypeStmt(node: t.AlterTypeStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'TYPE'];

    if (node.typeName && node.typeName.length > 0) {
      const typeNameStr = ListUtils.unwrapList(node.typeName)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(typeNameStr);
    }

    output.push('SET');

    if (node.options && node.options.length > 0) {
      const optionStrs = ListUtils.unwrapList(node.options).map(option => {
        const optionData = this.getNodeData(option);
        if (optionData.defname && optionData.arg) {
          const argValue = this.visit(optionData.arg, context);
          return `${QuoteUtils.quoteIdentifier(optionData.defname)} = ${argValue}`;
        }
        return this.visit(option, context);
      });
      output.push(`(${optionStrs.join(', ')})`);
    }

    return output.join(' ');
  }

  AlterRoleStmt(node: t.AlterRoleStmt, context: DeparserContext): string {
    // Check if this is an ALTER GROUP statement by looking for rolemembers DefElem
    const isGroupStatement = node.options &&
      ListUtils.unwrapList(node.options).some(option =>
        option.DefElem && option.DefElem.defname === 'rolemembers'
      );

    const output: string[] = ['ALTER', isGroupStatement ? 'GROUP' : 'ROLE'];

    if (node.role) {
      output.push(this.RoleSpec(node.role, context));
    }

    if (node.options) {
      const roleContext = context.spawn('AlterRoleStmt');

      // Handle GROUP operations specially based on action value
      if (isGroupStatement) {
        const roleMembersOption = ListUtils.unwrapList(node.options).find(option =>
          option.DefElem && option.DefElem.defname === 'rolemembers'
        );

        if (roleMembersOption && roleMembersOption.DefElem) {
          const operation = node.action === 1 ? 'ADD' : 'DROP';
          output.push(operation, 'USER');

          if (roleMembersOption.DefElem.arg && roleMembersOption.DefElem.arg.List) {
            const users = ListUtils.unwrapList(roleMembersOption.DefElem.arg.List.items)
              .map(user => this.visit(user, roleContext))
              .join(', ');
            output.push(users);
          }
        }
      } else {
        const options = ListUtils.unwrapList(node.options)
          .map(option => this.visit(option, roleContext))
          .join(' ');
        if (options) {
          output.push(options);
        }
      }
    }

    return output.join(' ');
  }

  DropRoleStmt(node: t.DropRoleStmt, context: DeparserContext): string {
    const output: string[] = ['DROP', 'ROLE'];

    if (node.missing_ok) {
      output.push('IF EXISTS');
    }

    if (node.roles) {
      const roleNames = ListUtils.unwrapList(node.roles)
        .map(role => this.visit(role, context))
        .join(', ');
      output.push(roleNames);
    }

    return output.join(' ');
  }

  DefineStmt(node: t.DefineStmt, context: DeparserContext): string {
    const output: string[] = [];

    if (!node.kind) {
      throw new Error('DefineStmt requires kind property');
    }

    switch (node.kind) {
    case 'OBJECT_OPERATOR':
      output.push('CREATE OPERATOR', this.qualifiedOperatorName(node.defnames));

      if (node.definition && node.definition.length > 0) {
        output.push('(');
        const definitions = ListUtils.unwrapList(node.definition).map(def => {
          if (def.DefElem) {
            const defElem = def.DefElem;
            const defName = defElem.defname;
            const defValue = defElem.arg;

            if (defName && defValue) {
              const quotedDefName = QuoteUtils.quoteIdentifier(defName);
              const preservedDefName = quotedDefName !== defName ? quotedDefName : this.preserveOperatorDefElemCase(defName);

              if ((defName.toLowerCase() === 'commutator' || defName.toLowerCase() === 'negator') && defValue.List) {
                const listItems = ListUtils.unwrapList(defValue.List.items);
                if (listItems.length > 0 && listItems.every(item => item.String)) {
                  return `${preservedDefName} = ${this.deparseOperatorName(listItems, context)}`;
                }
              }
              return `${preservedDefName} = ${this.visit(defValue, context)}`;
            } else if (defName && !defValue) {
              return QuoteUtils.keywordOrIdentifier(defName);
            }
          }
          return this.visit(def, context);
        });
        output.push(definitions.join(', '));
        output.push(')');
      }
      break;

    case 'OBJECT_TYPE':
      output.push('CREATE TYPE');

      if (node.defnames && node.defnames.length > 0) {
        output.push(ListUtils.unwrapList(node.defnames).map(name => this.visit(name, context)).join('.'));
      }

      if (node.definition && node.definition.length > 0) {
        const defineStmtContext = context.spawn('DefineStmt');
        const definitions = ListUtils.unwrapList(node.definition).map(def => {
          return this.visit(def, defineStmtContext);
        });
        output.push(`(${definitions.join(', ')})`);
      }
      break;

    case 'OBJECT_AGGREGATE':
      output.push('CREATE');
      if (node.replace) {
        output.push('OR REPLACE');
      }
      output.push('AGGREGATE');

      if (node.defnames && node.defnames.length > 0) {
        const nameStrs = ListUtils.unwrapList(node.defnames).map(name => this.visit(name, context));
        output.push(nameStrs.join('.'));
      }

      if (node.args && node.args.length > 0) {
        const args = ListUtils.unwrapList(node.args);

        // Check if this is an ordered-set aggregate (indicated by Integer(1) or empty Integer after List with FunctionParameter FUNC_PARAM_DEFAULT)
        const hasOrderedSetIndicator = args.some(arg => arg.Integer && arg.Integer.ival === 1);

        // Check for ORDER BY pattern: List with FunctionParameter FUNC_PARAM_DEFAULT followed by empty Integer
        const hasOrderByPattern = args.length >= 2 &&
            args[0].List &&
            args[0].List.items &&
            args[0].List.items.length === 1 &&
            args[0].List.items[0].FunctionParameter &&
            args[0].List.items[0].FunctionParameter.mode === 'FUNC_PARAM_DEFAULT' &&
            args[1].Integer && Object.keys(args[1].Integer).length === 0;

        const filteredArgs = args.filter(arg => {
          if (arg.Integer && (arg.Integer.ival === -1 || arg.Integer.ival === 1)) {
            return false;
          }
          if (arg.Integer && Object.keys(arg.Integer).length === 0 && hasOrderByPattern) {
            return false;
          }
          return true;
        });

        if (filteredArgs.length > 0) {
          if (hasOrderByPattern) {
            // Handle ORDER BY syntax for aggregates like myavg (ORDER BY numeric)
            const listArg = filteredArgs[0];
            if (listArg.List && listArg.List.items && listArg.List.items[0].FunctionParameter) {
              const functionParam = listArg.List.items[0].FunctionParameter;
              output.push(`(ORDER BY ${this.FunctionParameter(functionParam, context)})`);
            } else {
              const paramStr = this.visit(listArg, context);
              output.push(`(ORDER BY ${paramStr})`);
            }
          } else if (hasOrderedSetIndicator && filteredArgs.length === 1 && filteredArgs[0].List) {
            // Handle ordered-set aggregate with ORDER BY syntax
            const listArg = filteredArgs[0].List;
            if (listArg.items && listArg.items.length >= 2) {
              const items = ListUtils.unwrapList(listArg.items);
              const firstItem = this.visit(items[0], context);
              const remainingItems = items.slice(1).map(item => this.visit(item, context));

              output.push(`(${firstItem} ORDER BY ${remainingItems.join(', ')})`);
            } else if (listArg.items && listArg.items.length === 1) {
              // Handle single VARIADIC parameter in ordered-set context
              const item = listArg.items[0];
              if (item.FunctionParameter && item.FunctionParameter.mode === 'FUNC_PARAM_VARIADIC') {
                const paramStr = this.visit(item, context);
                output.push(`(${paramStr} ORDER BY ${paramStr})`);
              } else {
                const paramStr = this.visit(item, context);
                output.push(`(${paramStr})`);
              }
            } else {
              // Fallback to regular processing if structure is unexpected
              const argStrs = filteredArgs.map(arg => {
                if (Object.keys(arg).length === 0) {
                  return '*';
                }
                return this.visit(arg, context);
              });
              output.push(`(${argStrs.join(', ')})`);
            }
          } else {
            // Handle regular aggregate arguments
            const argStrs = filteredArgs.map(arg => {
              // Handle empty object representing * wildcard
              if (Object.keys(arg).length === 0) {
                return '*';
              }
              return this.visit(arg, context);
            });
            output.push(`(${argStrs.join(', ')})`);
          }
        }
      }

      if (node.definition && node.definition.length > 0) {
        const definitions = ListUtils.unwrapList(node.definition).map(def => {
          if (def.DefElem) {
            const defElem = def.DefElem;
            const defName = defElem.defname;
            const defValue = defElem.arg;

            if (defName && defValue) {
              const quotedDefName = QuoteUtils.quoteIdentifier(defName);

              // Handle String arguments with single quotes for string literals
              if (defValue.String) {
                return `${quotedDefName} = ${QuoteUtils.escape(defValue.String.sval)}`;
              }
              return `${quotedDefName} = ${this.visit(defValue, context)}`;
            }
          }
          return this.visit(def, context);
        });
        output.push(`(${definitions.join(', ')})`);
      }
      break;

    case 'OBJECT_TSDICTIONARY':
    case 'OBJECT_TSCONFIGURATION':
    case 'OBJECT_TSPARSER':
    case 'OBJECT_TSTEMPLATE':
      output.push('CREATE', this.getObjectTypeKeyword(node.kind));

      if (node.defnames && node.defnames.length > 0) {
        output.push(ListUtils.unwrapList(node.defnames).map(name => this.visit(name, context)).join('.'));
      }

      if (node.definition && node.definition.length > 0) {
        output.push('(');
        const definitions = ListUtils.unwrapList(node.definition).map(def => {
          if (def.DefElem) {
            const defElem = def.DefElem;
            const defName = defElem.defname;
            const defValue = defElem.arg;

            if (defName && defValue) {
              return `${QuoteUtils.quoteIdentifier(defName)} = ${this.visit(defValue, context)}`;
            }
          }
          return this.visit(def, context);
        });
        output.push(definitions.join(', '));
        output.push(')');
      }
      break;

    case 'OBJECT_COLLATION':
      output.push('CREATE COLLATION');

      if (node.defnames && node.defnames.length > 0) {
        output.push(ListUtils.unwrapList(node.defnames).map(name => this.visit(name, context)).join('.'));
      }

      if (node.definition && node.definition.length > 0) {
        const definitions = ListUtils.unwrapList(node.definition).map(def => {
          if (def.DefElem) {
            const defElem = def.DefElem;
            const defName = defElem.defname;
            const defValue = defElem.arg;

            if (defName && defValue) {
              // Handle FROM clause for collation definitions
              if (defName === 'from') {
                return `FROM ${this.visit(defValue, context)}`;
              }

              // For CREATE COLLATION, ensure String nodes are quoted as string literals
              let valueStr;
              if (defValue.String) {
                valueStr = QuoteUtils.escape(defValue.String.sval);
              } else {
                valueStr = this.visit(defValue, context);
              }
              return `${QuoteUtils.quoteIdentifier(defName)} = ${valueStr}`;
            }
          }
          return this.visit(def, context);
        });

        const hasFromClause = ListUtils.unwrapList(node.definition)
          .some(def => def.DefElem?.defname === 'from' && def.DefElem.arg);
        if (hasFromClause) {
          output.push(definitions.join(' '));
        } else {
          // Wrap parameter definitions in parentheses
          output.push(`(${definitions.join(', ')})`);
        }
      }
      break;

    default:
      throw new Error(`Unsupported DefineStmt kind: ${node.kind}`);
    }

    return output.join(' ');
  }

  AlterDatabaseStmt(node: t.AlterDatabaseStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'DATABASE'];

    if (node.dbname) {
      output.push(QuoteUtils.quoteIdentifier(node.dbname));
    }

    if (node.options && node.options.length > 0) {
      const options = ListUtils.unwrapList(node.options).map(opt => this.visit(opt, context));
      output.push(options.join(' '));
    }

    return output.join(' ');
  }

  AlterDatabaseRefreshCollStmt(node: t.AlterDatabaseRefreshCollStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER', 'DATABASE'];

    if (node.dbname) {
      output.push(QuoteUtils.quoteIdentifier(node.dbname));
    }

    output.push('REFRESH', 'COLLATION', 'VERSION');

    return output.join(' ');
  }

  PublicationObjSpec(node: t.PublicationObjSpec, context: DeparserContext): string {
    const output: string[] = [];

    if (node.pubobjtype === 'PUBLICATIONOBJ_TABLE') {
      output.push('TABLE');
      if (node.pubtable) {
        output.push(this.PublicationTable(node.pubtable, context));
      }
    } else if (node.pubobjtype === 'PUBLICATIONOBJ_TABLES_IN_SCHEMA') {
      output.push('TABLES IN SCHEMA');
      if (node.name) {
        output.push(QuoteUtils.quoteIdentifier(node.name));
      }
    } else if (node.pubobjtype === 'PUBLICATIONOBJ_TABLES_IN_CUR_SCHEMA') {
      output.push('TABLES IN SCHEMA CURRENT_SCHEMA');
    }

    return output.join(' ');
  }

  PublicationTable(node: t.PublicationTable, context: DeparserContext): string {
    const output: string[] = [];

    if (node.relation) {
      output.push(this.RangeVar(node.relation, context));
    }

    if (node.columns && node.columns.length > 0) {
      const columns = ListUtils.unwrapList(node.columns).map(col => this.visit(col, context));
      output.push(`(${columns.join(', ')})`);
    }

    if (node.whereClause) {
      output.push('WHERE');
      output.push(`(${this.visit(node.whereClause, context)})`);
    }

    return output.join(' ');
  }

  CreateAmStmt(node: t.CreateAmStmt, context: DeparserContext): string {
    const output: string[] = ['CREATE', 'ACCESS', 'METHOD'];

    if (node.amname) {
      output.push(QuoteUtils.quoteIdentifier(node.amname));
    }

    output.push('TYPE');

    switch (node.amtype) {
    case 'i':
      output.push('INDEX');
      break;
    case 't':
      output.push('TABLE');
      break;
    default:
      throw new Error('Invalid access method type');
    }

    if (node.handler_name && node.handler_name.length > 0) {
      output.push('HANDLER');
      const handlerName = ListUtils.unwrapList(node.handler_name)
        .map(name => this.visit(name, context))
        .join('.');
      output.push(handlerName);
    }

    return output.join(' ');
  }

  CreateOpClassItem(node: t.CreateOpClassItem, context: DeparserContext): string {
    const output: string[] = [];

    if (node.itemtype === 1) {
      output.push('OPERATOR');
      // For operators, always include the number (default to 0 if undefined)
      const operatorNumber = node.number !== undefined ? node.number : 0;
      output.push(operatorNumber.toString());
      if (node.name) {
        const opClassContext = context.spawn('CreateOpClassItem');
        const args = this.ObjectWithArgs({ ...node.name, objname: undefined }, opClassContext);
        output.push(this.qualifiedOperatorName(node.name.objname) + args);
      }
    } else if (node.itemtype === 2) {
      output.push('FUNCTION');
      // For functions, always include the number (default to 0 if undefined)
      const functionNumber = node.number !== undefined ? node.number : 0;
      output.push(functionNumber.toString());
      if (node.name) {
        const opClassContext = context.spawn('CreateOpClassItem');
        output.push(this.ObjectWithArgs(node.name, opClassContext));
      }
    } else if (node.itemtype === 3) {
      output.push('STORAGE');
      if (node.storedtype) {
        output.push(this.TypeName(node.storedtype, context));
      }
    } else {
      throw new Error('Invalid operator class item type');
    }

    if (node.order_family && node.order_family.length > 0) {
      output.push('FOR ORDER BY');
      const orderFamily = ListUtils.unwrapList(node.order_family)
        .map(family => this.visit(family, context))
        .join('.');
      output.push(orderFamily);
    }

    if (node.class_args && node.class_args.length > 0) {
      const classArgs = ListUtils.unwrapList(node.class_args)
        .map(arg => this.visit(arg, context))
        .join(', ');
      output.push(`(${classArgs})`);
    }

    return output.join(' ');
  }

  AlterFunctionStmt(node: t.AlterFunctionStmt, context: DeparserContext): string {
    const output: string[] = ['ALTER'];

    if (node.objtype === 'OBJECT_PROCEDURE') {
      output.push('PROCEDURE');
    } else {
      output.push('FUNCTION');
    }

    if (node.func) {
      output.push(this.ObjectWithArgs(node.func, context));
    }

    if (node.actions && node.actions.length > 0) {
      const alterFunctionContext = context.spawn('AlterFunctionStmt');
      const actionStrs = ListUtils.unwrapList(node.actions).map(action => this.visit(action, alterFunctionContext));
      output.push(actionStrs.join(' '));
    }

    return output.join(' ');
  }
}
