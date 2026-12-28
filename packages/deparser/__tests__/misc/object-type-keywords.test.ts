import { Deparser } from '../../src/deparser';
import { OBJECT_TYPE_KEYWORDS } from '../../src/utils/object-type-keywords';

const str = (sval: string): any => ({ String: { sval } });
const relation: any = { relname: 't', inh: true, relpersistence: 'p' };
const role: any = { roletype: 'ROLESPEC_CSTRING', rolename: 'r' };

const deparse = (node: any): string => {
  try {
    return Deparser.deparse(node);
  } catch (e) {
    return `throws ${(e as Error).message}`;
  }
};

const statements = (objtype: string): Record<string, string> => {
  const out: Record<string, string> = {
    drop: deparse({ DropStmt: { removeType: objtype, objects: [str('x')], behavior: 'DROP_RESTRICT' } }),
    alterTable: deparse({ AlterTableStmt: { objtype, relation } }),
    comment: deparse({ CommentStmt: { objtype, object: str('x'), comment: 'c' } }),
    securityLabel: deparse({ SecLabelStmt: { objtype, object: str('x'), label: 'l' } }),
    define: deparse({
      DefineStmt: { kind: objtype, defnames: [str('s'), str('x')], definition: [{ DefElem: { defname: 'a', arg: str('b') } }] }
    }),
    owner: deparse({ AlterOwnerStmt: { objectType: objtype, object: str('x'), newowner: role } }),
  };
  for (const relationType of ['OBJECT_TABLE', 'OBJECT_VIEW', 'OBJECT_FOREIGN_TABLE', 'OBJECT_TYPE']) {
    out[`rename on ${relationType}`] = deparse({
      RenameStmt: { renameType: objtype, relationType, relation, subname: 'a', newname: 'b' }
    });
  }
  out['rename object'] = deparse({ RenameStmt: { renameType: objtype, object: str('x'), newname: 'b' } });
  for (const targtype of ['ACL_TARGET_OBJECT', 'ACL_TARGET_ALL_IN_SCHEMA', 'ACL_TARGET_DEFAULTS']) {
    out[`grant ${targtype}`] = deparse({
      GrantStmt: {
        is_grant: true,
        targtype,
        objtype,
        objects: [str('x')],
        privileges: [{ AccessPriv: { priv_name: 'select' } }],
        grantees: [{ RoleSpec: role }]
      }
    });
  }
  return out;
};

describe('object type keywords', () => {
  it.each(Object.keys(OBJECT_TYPE_KEYWORDS))('%s in every statement that names an object type', (objtype) => {
    expect(statements(objtype)).toMatchSnapshot();
  });

  it('defaults to TABLE when ALTER TABLE has no object type', () => {
    expect(Deparser.deparse({ AlterTableStmt: { relation } } as any)).toBe('ALTER TABLE t');
  });

  it('rejects an object type that is not in @pgsql/types', () => {
    expect(() => Deparser.deparse({ DropStmt: { removeType: 'OBJECT_BOGUS', objects: [str('x')] } } as any))
      .toThrow('Unsupported objectType: OBJECT_BOGUS');
  });

  it('does not take an inherited property name for an object type', () => {
    expect(() => Deparser.deparse({ DropStmt: { removeType: 'constructor', objects: [str('x')] } } as any))
      .toThrow('Unsupported objectType: constructor');
    const grant = (targtype: string): any => ({
      GrantStmt: { is_grant: true, targtype, objtype: 'constructor', objects: [str('x')], grantees: [{ RoleSpec: role }] }
    });
    expect(Deparser.deparse(grant('ACL_TARGET_ALL_IN_SCHEMA'))).toBe('GRANT ALL ON ALL TABLES IN SCHEMA x TO r');
    expect(Deparser.deparse(grant('ACL_TARGET_DEFAULTS'))).toBe('GRANT ALL ON x TO r');
  });
});
