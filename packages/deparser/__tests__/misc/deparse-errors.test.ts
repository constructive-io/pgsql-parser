import { Deparser } from '../../src/deparser';

const bad: any = { NotANode: {} };
const rangeVar = (relname: string): any => ({ RangeVar: { relname, inh: true, relpersistence: 'p' } });
const column = (name: string): any => ({ ColumnRef: { fields: [{ String: { sval: name } }] } });
const resTarget = (val: any): any => ({ ResTarget: { val } });
const funcCall = (name: string): any => ({ FuncCall: { funcname: [{ String: { sval: name } }] } });

describe('deparse errors are not swallowed', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('throws on a DELETE USING item it cannot deparse', () => {
    const stmt: any = {
      DeleteStmt: {
        relation: rangeVar('t').RangeVar,
        usingClause: [rangeVar('u'), bad]
      }
    };
    expect(() => Deparser.deparse(stmt)).toThrow('NotANode');
  });

  it.each([
    ['DeleteStmt', { relation: rangeVar('t').RangeVar }],
    ['UpdateStmt', { relation: rangeVar('t').RangeVar, targetList: [{ ResTarget: { name: 'a', val: column('b') } }] }],
    ['InsertStmt', { relation: rangeVar('t').RangeVar, override: 'OVERRIDING_NOT_SET' }]
  ])('throws on a %s RETURNING item it cannot deparse', (type, body) => {
    const stmt: any = {
      [type]: { ...body, returningClause: { exprs: [resTarget(column('a')), resTarget(bad)] } }
    };
    expect(() => Deparser.deparse(stmt)).toThrow('NotANode');
  });

  it('throws on a function it cannot deparse in a function list', () => {
    const stmt: any = {
      RangeFunction: { functions: [{ List: { items: [funcCall('f')] } }, { List: { items: [bad] } }] }
    };
    expect(() => Deparser.deparse(stmt)).toThrow('NotANode');
  });

  it('throws on a function it cannot deparse in ROWS FROM', () => {
    const stmt: any = {
      RangeFunction: { is_rowsfrom: true, functions: [{ List: { items: [funcCall('f')] } }, { List: { items: [bad] } }] }
    };
    expect(() => Deparser.deparse(stmt)).toThrow('NotANode');
  });

  it('throws on a constant it does not recognise', () => {
    expect(() => Deparser.deparse({ A_Const: { unknown: 1 } } as any)).toThrow('A_Const');
  });

  it('still deparses NULL constants', () => {
    expect(Deparser.deparse({ A_Const: { isnull: true } } as any)).toBe('NULL');
  });
});
