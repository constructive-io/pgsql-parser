import { Deparser } from '../../src/deparser';
import { legacyNodeTags, visitedNodeTags } from '../../src/visitors/node-tags';

const column = (name: string): any => ({ ColumnRef: { fields: [{ String: { sval: name } }] } });

describe('node dispatch', () => {
  it('has a visitor for every listed node type', () => {
    const deparser: any = new Deparser([]);
    for (const tag of [...visitedNodeTags, ...legacyNodeTags]) {
      expect(typeof deparser[tag]).toBe('function');
    }
  });

  it('deparses a node by its type key', () => {
    expect(Deparser.deparse(column('a'))).toBe('a');
  });

  it('deparses the Null node of older versions', () => {
    expect(Deparser.deparse({ Null: {} } as any)).toBe('NULL');
  });

  it('skips empty nodes', () => {
    expect(Deparser.deparse({} as any)).toBe('');
  });

  it('rejects node types that are not in @pgsql/types', () => {
    expect(() => Deparser.deparse({ NotANode: {} } as any)).toThrow('does not handle node type: NotANode');
  });

  it.each([
    'visit',
    'deparse',
    'deparseQuery',
    'constructor',
    'toString',
    'getNodeType',
    'createContext',
    'formatTypeMods',
    'deparseReturningList',
  ])('does not treat the %s method as a node type', (name) => {
    expect(() => Deparser.deparse({ [name]: {} } as any)).toThrow(`does not handle node type: ${name}`);
  });

  it.each(['roletype', 'targetList', 'aliasname', 'schemaname', 'ctes', 'relname', 'rel', 'objname'])(
    'does not treat the %s field name as a node type',
    (name) => {
      expect(() => Deparser.deparse({ [name]: { rolename: 'a', relname: 'a' } } as any)).toThrow(
        `does not handle node type: ${name}`
      );
    }
  );

  it('rejects a node with more than one type key', () => {
    const node: any = { ...column('a'), String: { sval: 'b' } };
    expect(() => Deparser.deparse(node)).toThrow('single type key, got: ColumnRef, String');
  });

  it('rejects a node whose value is not an object', () => {
    expect(() => Deparser.deparse({ ColumnRef: 'a' } as any)).toThrow('expects an object for node type: ColumnRef');
    expect(() => Deparser.deparse({ ColumnRef: null } as any)).toThrow('expects an object for node type: ColumnRef');
  });
});
