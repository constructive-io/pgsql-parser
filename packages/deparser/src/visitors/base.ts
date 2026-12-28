import { Node } from '@pgsql/types';

import { SqlFormatter } from '../utils/sql-formatter';

export interface DeparserContextOptions {
  indentLevel?: number;
  prettyMode?: boolean;
  formatter?: SqlFormatter;
  /** Type of the node that spawned this context */
  parentNodeType?: string;
  isStringLiteral?: boolean;
  insertColumns?: boolean;
  update?: boolean;
  bool?: boolean;
  isColumnConstraint?: boolean;
  isDomainConstraint?: boolean;
  alterColumnOptions?: boolean;
  alterTableOptions?: boolean;
  isEnumValue?: boolean;
  objtype?: string;
}

export class DeparserContext {
  readonly indentLevel: number;
  readonly prettyMode: boolean;
  readonly parentNodeType?: string;
  private readonly formatter: SqlFormatter;
  readonly isStringLiteral?: boolean;
  readonly insertColumns?: boolean;
  readonly update?: boolean;
  readonly bool?: boolean;
  readonly isColumnConstraint?: boolean;
  readonly isDomainConstraint?: boolean;
  readonly alterColumnOptions?: boolean;
  readonly alterTableOptions?: boolean;
  readonly isEnumValue?: boolean;
  readonly objtype?: string;

  constructor(options: DeparserContextOptions = {}) {
    const prettyMode = options.prettyMode ?? true;
    this.indentLevel = options.indentLevel ?? 0;
    this.prettyMode = prettyMode;
    this.parentNodeType = options.parentNodeType;
    this.formatter = options.formatter || new SqlFormatter('\n', '  ', prettyMode);
    this.isStringLiteral = options.isStringLiteral;
    this.insertColumns = options.insertColumns;
    this.update = options.update;
    this.bool = options.bool;
    this.isColumnConstraint = options.isColumnConstraint;
    this.isDomainConstraint = options.isDomainConstraint;
    this.alterColumnOptions = options.alterColumnOptions;
    this.alterTableOptions = options.alterTableOptions;
    this.isEnumValue = options.isEnumValue;
    this.objtype = options.objtype;
  }

  spawn(nodeType: string, overrides: Omit<DeparserContextOptions, 'formatter' | 'prettyMode' | 'parentNodeType'> = {}): DeparserContext {
    return new DeparserContext({
      indentLevel: this.indentLevel,
      prettyMode: this.prettyMode,
      formatter: this.formatter,
      isStringLiteral: this.isStringLiteral,
      insertColumns: this.insertColumns,
      update: this.update,
      bool: this.bool,
      isColumnConstraint: this.isColumnConstraint,
      isDomainConstraint: this.isDomainConstraint,
      alterColumnOptions: this.alterColumnOptions,
      alterTableOptions: this.alterTableOptions,
      isEnumValue: this.isEnumValue,
      objtype: this.objtype,
      ...overrides,
      parentNodeType: nodeType,
    });
  }

  indent(text: string, count?: number): string {
    if (!this.prettyMode) {
      return text;
    }
    const indentCount = count !== undefined ? count : this.indentLevel + 1;
    return this.formatter.indent(text, indentCount);
  }

  newline(): string {
    return this.formatter.newline();
  }

  parens(content: string): string {
    return this.formatter.parens(content);
  }

  format(parts: string[], separator?: string): string {
    return this.formatter.format(parts, separator);
  }

  isPretty(): boolean {
    return this.formatter.isPretty();
  }
}

export interface DeparserVisitor {
  visit(node: Node, context?: DeparserContext): string;
}

export abstract class BaseVisitor implements DeparserVisitor {
  abstract visit(node: Node, context?: DeparserContext): string;

  protected getNodeType(node: Node): string {
    return Object.keys(node)[0];
  }

  protected getNodeData(node: Node): any {
    const type = this.getNodeType(node);
    return (node as any)[type];
  }

  protected formatList(items: any[], separator: string = ', ', prefix: string = '', formatter: (item: any) => string): string {
    if (!items || items.length === 0) {
      return '';
    }

    return items
      .map(item => `${prefix}${formatter(item)}`)
      .join(separator);
  }

  protected formatParts(parts: string[], separator: string = ' '): string {
    return parts.filter(part => part !== null && part !== undefined && part !== '').join(separator);
  }

  protected formatParens(content: string): string {
    return `(${content})`;
  }

  protected formatIndent(text: string, count: number = 1): string {
    return text;
  }
}
