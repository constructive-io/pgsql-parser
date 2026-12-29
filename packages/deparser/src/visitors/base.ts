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

  /** Items of a clause: one per indented line when pretty, otherwise on one line. */
  list(items: string[], separator: string = ','): string {
    if (!this.prettyMode) {
      return items.join(separator + ' ');
    }
    return items.map(item => this.indent(item)).join(separator + this.newline());
  }

  /** A keyword followed by its items. */
  clause(keyword: string, items: string[], separator: string = ','): string {
    if (items.length === 0) {
      return keyword;
    }
    return keyword + (this.prettyMode ? this.newline() : ' ') + this.list(items, separator);
  }

  /** A parenthesized list. */
  block(items: string[], separator: string = ','): string {
    if (!this.prettyMode) {
      return this.parens(items.join(separator + ' '));
    }
    return this.parens(this.newline() + this.list(items, separator) + this.newline());
  }

  /** The clauses of a statement: one per line when pretty. */
  lines(clauses: string[]): string {
    if (!this.prettyMode) {
      return clauses.join(' ');
    }
    return clauses.filter(clause => clause.trim() !== '').join(this.newline());
  }

  /** A sub-clause that starts its own indented line when pretty. Join the parts with words(). */
  ownLine(text: string): string {
    return this.prettyMode ? this.newline() + this.indent(text) : text;
  }

  /** Joins parts with spaces; a part that starts its own line needs none. */
  words(parts: string[]): string {
    const newline = this.newline();
    const startsLine = (part: string) => this.prettyMode && newline !== '' && part.startsWith(newline);
    return parts.map((part, index) => (index === 0 || startsLine(part) ? part : ' ' + part)).join('');
  }

  /** Operands of AND / OR: each operator starts its own indented line when pretty. */
  chain(operands: string[], operator: string): string {
    return operands.join(this.prettyMode ? this.newline() + this.indent(operator + ' ') : ` ${operator} `);
  }

  /**
   * A keyword and its condition. BoolExpr indents its own AND / OR lines,
   * so only the first line of the condition is indented here.
   */
  condition(keyword: string, expression: string): string {
    if (!this.prettyMode) {
      return keyword + ' ' + expression;
    }
    const [first, ...rest] = expression.split(this.newline());
    return [keyword, this.indent(first), ...rest].join(this.newline());
  }
}

export interface DeparserVisitor {
  visit(node: Node, context?: DeparserContext): string;
}
