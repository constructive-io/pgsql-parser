import { nameOf, namesOf, stringValue } from '../../src/utils/node-utils';

describe('node utils', () => {
  it('reads the text of a String node', () => {
    expect(nameOf({ String: { sval: 'a' } })).toBe('a');
    expect(nameOf({ String: { str: 'b' } })).toBe('b');
    expect(nameOf({ A_Star: {} })).toBe('');
    expect(nameOf(undefined)).toBe('');
  });

  it('reads a name list and skips non-names', () => {
    expect(namesOf([{ String: { sval: 'pg_catalog' } }, { A_Star: {} }, { String: { sval: 'int4' } }]))
      .toEqual(['pg_catalog', 'int4']);
    expect(namesOf(undefined)).toEqual([]);
  });

  it('reads string values from wrapped, bare and nested nodes', () => {
    expect(stringValue({ String: { sval: 'on' } })).toBe('on');
    expect(stringValue({ A_Const: { sval: { sval: 'on' } } })).toBe('on');
    expect(stringValue({ sval: 'on' })).toBe('on');
    expect(stringValue({ Integer: { ival: 1 } })).toBeUndefined();
    expect(stringValue(undefined)).toBeUndefined();
  });
});
