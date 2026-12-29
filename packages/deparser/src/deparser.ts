import { Node } from '@pgsql/types';
import * as t from '@pgsql/types';

import { DeparserContext, DeparserVisitor } from './visitors/base';
import { DeparserOptions } from './visitors/core';
import { NodeVisitors } from './visitors/node-tags';
import { UtilityVisitors } from './visitors/utility';

// Type guards for better type safety
function isParseResult(obj: unknown): obj is t.ParseResult {
  // A ParseResult is an object that could have stmts (but not required)
  // and is not already wrapped as a Node
  // IMPORTANT: ParseResult.stmts is "repeated RawStmt" in protobuf, meaning
  // the array contains RawStmt objects inline (not wrapped as { RawStmt: ... })
  // Example: { version: 170004, stmts: [{ stmt: {...}, stmt_len: 32 }] }
  return !!obj && typeof obj === 'object' &&
    !Array.isArray(obj) &&
    !('ParseResult' in obj) &&
    !('RawStmt' in obj) &&
    // Check if it looks like a ParseResult (has stmts or version)
    ('stmts' in obj || 'version' in obj);
}

export class Deparser extends UtilityVisitors implements DeparserVisitor, NodeVisitors {
  private tree: Node[];

  constructor(tree: Node | Node[] | t.ParseResult, opts: DeparserOptions = {}) {
    super(opts);

    // Handle different input types
    if (isParseResult(tree)) {
      // Duck-typed ParseResult (backward compatibility)
      // Wrap it as a proper Node for consistent handling
      this.tree = [{ ParseResult: tree } as Node];
    } else if (Array.isArray(tree)) {
      // Array of Nodes
      this.tree = tree;
    } else {
      // Single Node (including wrapped ParseResult)
      this.tree = [tree as Node];
    }
  }

  /**
   * Static method to deparse PostgreSQL AST nodes to SQL
   * @param query - Can be:
   *   - ParseResult from libpg-query (e.g., { version: 170004, stmts: [...] })
   *   - Wrapped ParseResult node (e.g., { ParseResult: {...} })
   *   - Wrapped RawStmt node (e.g., { RawStmt: {...} })
   *   - Array of Nodes
   *   - Single Node (e.g., { SelectStmt: {...} })
   * @param opts - Deparser options for formatting
   * @returns The deparsed SQL string
   */
  static deparse(query: Node | Node[] | t.ParseResult, opts: DeparserOptions = {}): string {
    return new Deparser(query, opts).deparseQuery();
  }

  deparseQuery(): string {
    const context = this.createContext();
    return this.tree
      .map(node => {
        // All nodes should go through the standard deparse method
        // which will route to the appropriate handler
        const result = this.deparse(node, context);
        return result || '';
      })
      .filter(result => result !== '')
      .join(context.newline() + context.newline());
  }

  ParseResult(node: t.ParseResult, context: DeparserContext): string {
    if (!node.stmts || node.stmts.length === 0) {
      return '';
    }

    // Deparse each RawStmt in the ParseResult
    // Note: node.stmts is "repeated RawStmt" so contains RawStmt objects inline
    // Each element has structure: { stmt: Node, stmt_len?: number, stmt_location?: number }
    return node.stmts
      .filter((rawStmt: t.RawStmt) => rawStmt != null)
      .map((rawStmt: t.RawStmt) => this.RawStmt(rawStmt, context))
      .filter((result: string) => result !== '')
      .join(context.newline() + context.newline());
  }

  RawStmt(node: t.RawStmt, context: DeparserContext): string {
    if (!node.stmt) {
      return '';
    }

    const deparsedStmt = this.deparse(node.stmt, context);

    // Add semicolon if stmt_len is provided (indicates it had one in original)
    if (node.stmt_len) {
      return deparsedStmt + ';';
    }
    return deparsedStmt;
  }
}

export { DeparserOptions };
