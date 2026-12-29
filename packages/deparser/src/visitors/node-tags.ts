import { Node } from '@pgsql/types';

import { DeparserContext } from './base';

type NodeOf<T> = T extends unknown ? keyof T : never;

export type NodeTag = NodeOf<Node>;
export type NodeData<K extends NodeTag> = Extract<Node, Record<K, unknown>>[K];

export const visitedNodeTags = [
  'ATAlterConstraint', 'A_ArrayExpr', 'A_Const', 'A_Expr', 'A_Indices', 'A_Indirection',
  'A_Star', 'AccessPriv', 'Aggref', 'Alias', 'AlterCollationStmt',
  'AlterDatabaseRefreshCollStmt', 'AlterDatabaseSetStmt', 'AlterDatabaseStmt',
  'AlterDefaultPrivilegesStmt', 'AlterDomainStmt', 'AlterEnumStmt', 'AlterEventTrigStmt',
  'AlterExtensionContentsStmt', 'AlterExtensionStmt', 'AlterFdwStmt', 'AlterForeignServerStmt',
  'AlterFunctionStmt', 'AlterObjectSchemaStmt', 'AlterOpFamilyStmt', 'AlterOperatorStmt',
  'AlterOwnerStmt', 'AlterPolicyStmt', 'AlterPublicationStmt', 'AlterRoleSetStmt',
  'AlterRoleStmt', 'AlterSeqStmt', 'AlterStatsStmt', 'AlterSubscriptionStmt', 'AlterSystemStmt',
  'AlterTSConfigurationStmt', 'AlterTSDictionaryStmt', 'AlterTableCmd', 'AlterTableMoveAllStmt',
  'AlterTableSpaceOptionsStmt', 'AlterTableStmt', 'AlterTypeStmt', 'AlterUserMappingStmt',
  'ArrayCoerceExpr', 'BitString', 'BoolExpr', 'Boolean', 'BooleanTest', 'CallContext',
  'CallStmt', 'CaseExpr', 'CaseWhen', 'CheckPointStmt', 'ClosePortalStmt', 'ClusterStmt',
  'CoalesceExpr', 'CoerceViaIO', 'CollateClause', 'ColumnDef', 'ColumnRef', 'CommentStmt',
  'CommonTableExpr', 'CompositeTypeStmt', 'Constraint', 'ConstraintsSetStmt',
  'ConvertRowtypeExpr', 'CopyStmt', 'CreateAmStmt', 'CreateCastStmt', 'CreateConversionStmt',
  'CreateDomainStmt', 'CreateEnumStmt', 'CreateEventTrigStmt', 'CreateExtensionStmt',
  'CreateFdwStmt', 'CreateForeignServerStmt', 'CreateForeignTableStmt', 'CreateFunctionStmt',
  'CreateOpClassItem', 'CreateOpClassStmt', 'CreateOpFamilyStmt', 'CreatePLangStmt',
  'CreatePolicyStmt', 'CreatePublicationStmt', 'CreateRangeStmt', 'CreateRoleStmt',
  'CreateSchemaStmt', 'CreateSeqStmt', 'CreateStatsStmt', 'CreateStmt',
  'CreateSubscriptionStmt', 'CreateTableAsStmt', 'CreateTableSpaceStmt', 'CreateTransformStmt',
  'CreateTrigStmt', 'CreateUserMappingStmt', 'CreatedbStmt', 'CurrentOfExpr', 'DeallocateStmt',
  'DeclareCursorStmt', 'DefElem', 'DefineStmt', 'DeleteStmt', 'DiscardStmt', 'DistinctExpr',
  'DoStmt', 'DropOwnedStmt', 'DropRoleStmt', 'DropStmt', 'DropSubscriptionStmt',
  'DropTableSpaceStmt', 'DropUserMappingStmt', 'DropdbStmt', 'ExecuteStmt', 'ExplainStmt',
  'FetchStmt', 'FieldSelect', 'Float', 'FromExpr', 'FuncCall', 'FuncExpr', 'FunctionParameter',
  'GrantRoleStmt', 'GrantStmt', 'GroupingFunc', 'GroupingSet', 'ImportForeignSchemaStmt',
  'IndexElem', 'IndexStmt', 'InlineCodeBlock', 'InsertStmt', 'Integer', 'IntoClause',
  'JoinExpr', 'JsonArgument', 'JsonArrayAgg', 'JsonArrayConstructor',
  'JsonArrayQueryConstructor', 'JsonBehavior', 'JsonFuncExpr', 'JsonIsPredicate',
  'JsonKeyValue', 'JsonObjectAgg', 'JsonObjectConstructor', 'JsonParseExpr', 'JsonScalarExpr',
  'JsonSerializeExpr', 'JsonTable', 'JsonTableColumn', 'JsonTablePathSpec', 'JsonValueExpr',
  'List', 'ListenStmt', 'LoadStmt', 'LockStmt', 'LockingClause', 'MergeStmt',
  'MergeSupportFunc', 'MergeWhenClause', 'MinMaxExpr', 'MultiAssignRef', 'NamedArgExpr',
  'NotifyStmt', 'NullIfExpr', 'NullTest', 'ObjectWithArgs', 'OnConflictExpr', 'OpExpr',
  'PLAssignStmt', 'ParamRef', 'ParseResult', 'PartitionCmd', 'PartitionElem', 'PrepareStmt',
  'PublicationObjSpec', 'PublicationTable', 'RangeFunction', 'RangeSubselect', 'RangeTableFunc',
  'RangeTableFuncCol', 'RangeTableSample', 'RangeVar', 'RawStmt', 'ReassignOwnedStmt',
  'RefreshMatViewStmt', 'ReindexStmt', 'RelabelType', 'RenameStmt', 'ReplicaIdentityStmt',
  'ResTarget', 'ReturnStmt', 'ReturningClause', 'ReturningOption', 'RoleSpec', 'RowExpr',
  'RuleStmt', 'SQLValueFunction', 'ScalarArrayOpExpr', 'ScanToken', 'SecLabelStmt',
  'SelectStmt', 'SetOperationStmt', 'SetToDefault', 'SortBy', 'StatsElem', 'String', 'SubLink',
  'TableFunc', 'TableLikeClause', 'TransactionStmt', 'TriggerTransition', 'TruncateStmt',
  'TypeCast', 'TypeName', 'UnlistenStmt', 'UpdateStmt', 'VacuumRelation', 'VacuumStmt', 'Var',
  'VariableSetStmt', 'VariableShowStmt', 'ViewStmt', 'WindowDef', 'WindowFunc', 'WithClause',
  'XmlExpr', 'XmlSerialize',
] as const;

// Node types that only appear inside another node, or only in analyzed trees
const unvisitedNodeTags = [
  'AlterObjectDependsStmt', 'AlternativeSubPlan', 'ArrayExpr', 'CTECycleClause',
  'CTESearchClause', 'CaseTestExpr', 'CoerceToDomain', 'CoerceToDomainValue', 'CollateExpr',
  'FieldStore', 'FilterColumn', 'Function', 'InferClause', 'InferenceElem', 'IntList',
  'JsonAggConstructor', 'JsonConstructorExpr', 'JsonExpr', 'JsonFormat', 'JsonOutput',
  'JsonReturning', 'JsonTablePath', 'JsonTablePathScan', 'JsonTableSiblingJoin', 'MergeAction',
  'NextValueExpr', 'OidList', 'OnConflictClause', 'Param', 'PartitionBoundSpec',
  'PartitionRangeDatum', 'PartitionSpec', 'Query', 'RTEPermissionInfo', 'RangeTblEntry',
  'RangeTblFunction', 'RangeTblRef', 'ReturningExpr', 'RowCompareExpr', 'RowMarkClause',
  'ScanResult', 'SortGroupClause', 'SubPlan', 'SubscriptingRef', 'SummaryResult', 'Table',
  'TableSampleClause', 'TargetEntry', 'WindowClause', 'WindowFuncRunCondition',
  'WithCheckOption',
] as const;

// Node types removed from @pgsql/types that trees upgraded from older versions still contain
export const legacyNodeTags = ['Null'] as const;

export type VisitedNodeTag = typeof visitedNodeTags[number];
export type LegacyNodeTag = typeof legacyNodeTags[number];

export type NodeVisitors = {
  [K in VisitedNodeTag]: (node: NodeData<K>, context: DeparserContext) => string;
} & {
  [K in LegacyNodeTag]: (node: object, context: DeparserContext) => string;
};

// Fails to compile when @pgsql/types has a node type that is in neither list
// (skipped when NodeTag is any string, as in the PG 13-17 builds, which have no @pgsql/types)
type UnlistedNodeTag = string extends NodeTag
  ? never
  : Exclude<NodeTag, VisitedNodeTag | typeof unvisitedNodeTags[number]>;
const allNodeTagsListed: [UnlistedNodeTag] extends [never] ? true : UnlistedNodeTag = true;
void allNodeTagsListed;

const visitedNodeTagSet: ReadonlySet<string> = new Set([...visitedNodeTags, ...legacyNodeTags]);

export function isVisitedNodeTag(tag: string): tag is VisitedNodeTag | LegacyNodeTag {
  return visitedNodeTagSet.has(tag);
}
