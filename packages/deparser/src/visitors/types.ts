import { QuoteUtils } from '@pgsql/quotes';
import * as t from '@pgsql/types';

import { ListUtils } from '../utils/list-utils';
import { namesOf } from '../utils/node-utils';
import { DeparserContext } from './base';
import { CoreVisitors } from './core';

// Type names and type modifiers
export abstract class TypeVisitors extends CoreVisitors {
  TypeName(node: t.TypeName, context: DeparserContext): string {
    if (!node.names) {
      return '';
    }

    const output: string[] = [];

    // Handle SETOF keyword
    if (node.setof) {
      output.push('SETOF');
    }

    const names = namesOf(node.names);

    if (names.length === 0) {
      return '';
    }

    let args: string | null = null;
    if (node.typmods) {
      const isInterval = names.includes('interval');

      if (isInterval) {
        args = this.formatIntervalTypeMods(node.typmods, context);
        // For interval types, we'll handle the formatting differently to avoid parentheses
      } else {
        args = this.formatTypeMods(node.typmods, context);
      }
    } else if (node.typemod && node.typemod !== -1) {
      args = this.formatSingleTypeMod(node.typemod, names[0]);
    }

    const mods = (name: string, size: string | null) => {
      if (size != null) {
        // For interval types, use space separation for fields in all contexts
        if (name === 'interval') {
          // If size starts with '(', it's precision - keep parentheses
          if (size.startsWith('(')) {
            return `${name}${size}`;
          }
          // Otherwise it's a field specification - use space separation
          return `${name} ${size}`;
        }
        return `${name}(${size})`;
      }
      return name;
    };

    const formatArrayBounds = (arrayBounds: any[]): string => {
      return arrayBounds.map(bound => {
        if (bound.Integer && bound.Integer.ival !== undefined && bound.Integer.ival !== -1) {
          return `[${bound.Integer.ival}]`;
        }
        return '[]';
      }).join('');
    };

    if (names.length === 1) {
      const typeName = names[0];

      const quotedName = typeName === 'char'
        ? QuoteUtils.quoteIdentifier(typeName)
        : QuoteUtils.quoteIdentifierTypeName(typeName);
      let result = mods(quotedName, args);

      if (node.arrayBounds && node.arrayBounds.length > 0) {
        result += formatArrayBounds(node.arrayBounds);
      }

      output.push(result);
      return output.join(' ');
    }

    if (names.length === 2) {
      const [catalog, type] = names;

      if (catalog === 'pg_catalog') {
        let typeName = `${catalog}.${QuoteUtils.quoteIdentifierAfterDot(type)}`;

        if (type === 'char') {
          typeName = `${catalog}.${QuoteUtils.quoteIdentifier(type)}`;
        } else if (type === 'bpchar' && args) {
          typeName = 'char';
        } else if (type === 'varchar') {
          typeName = 'varchar';
        } else if (type === 'numeric') {
          typeName = 'numeric';
        } else if (type === 'int4') {
          typeName = 'int';
        } else if (type === 'float8') {
          typeName = 'double precision';
        } else if (type === 'float4') {
          typeName = 'real';
        } else if (type === 'int8') {
          typeName = 'bigint';
        } else if (type === 'int2') {
          typeName = 'smallint';
        } else if (type === 'bool') {
          typeName = 'boolean';
        } else if (type === 'interval') {
          typeName = 'interval';
        } else if (type === 'timestamptz') {
          if (args) {
            typeName = `timestamp(${args}) with time zone`;
            args = null; // Don't apply args again in mods()
          } else {
            typeName = 'timestamp with time zone';
          }
        } else if (type === 'timetz') {
          if (args) {
            typeName = `time(${args}) with time zone`;
            args = null; // Don't apply args again in mods()
          } else {
            typeName = 'time with time zone';
          }
        } else if (type === 'timestamp') {
          if (args) {
            typeName = `timestamp(${args})`;
            args = null; // Don't apply args again in mods()
          } else {
            typeName = 'timestamp';
          }
        } else if (type === 'time') {
          if (args) {
            typeName = `time(${args})`;
            args = null; // Don't apply args again in mods()
          } else {
            typeName = 'time';
          }
        }

        let result = mods(typeName, args);

        if (node.arrayBounds && node.arrayBounds.length > 0) {
          result += formatArrayBounds(node.arrayBounds);
        }

        output.push(result);
        return output.join(' ');
      }
    }

    // Use type-name quoting for non-pg_catalog types
    // This allows keywords like 'json', 'int', 'boolean' to remain unquoted in type positions
    let result = mods(QuoteUtils.quoteTypeDottedName(names), args);

    if (node.arrayBounds && node.arrayBounds.length > 0) {
      result += formatArrayBounds(node.arrayBounds);
    }

    output.push(result);
    return output.join(' ');
  }

  private formatIntervalTypeMods(typmods: t.Node[], context: DeparserContext): string | null {
    if (!typmods || typmods.length === 0) {
      return null;
    }

    const mods = ListUtils.unwrapList(typmods);
    const intervalFields: { [key: number]: string } = {
      4: 'year',
      2: 'month',
      8: 'day',
      1024: 'hour',
      2048: 'minute',
      4096: 'second',
      6: 'year to month',
      1032: 'day to hour',
      3080: 'day to minute',
      7176: 'day to second',
      3072: 'hour to minute',
      7168: 'hour to second',
      6144: 'minute to second'
    };

    // Handle single modifier - could be field or precision
    if (mods.length === 1) {
      const mod = mods[0];
      if (mod && typeof mod === 'object') {
        const aConst = (mod as any).A_Const;
        if (aConst && aConst.ival !== undefined) {
          const ivalValue = typeof aConst.ival === 'object' ? aConst.ival.ival : aConst.ival;
          if (ivalValue !== undefined) {
            // Check if it's a known interval field
            if (intervalFields[ivalValue]) {
              return intervalFields[ivalValue];
            }
            return `(${ivalValue})`;
          }
        }
      }
    }

    // Handle interval precision: interval(0), interval(3), etc.
    if (mods.length === 2) {
      const firstMod = mods[0];
      const secondMod = mods[1];

      if (firstMod && typeof firstMod === 'object') {
        const firstConst = (firstMod as any).A_Const;
        if (firstConst && firstConst.ival !== undefined) {
          const firstValue = typeof firstConst.ival === 'object' ? firstConst.ival.ival : firstConst.ival;

          // Check if second mod is precision (empty ival object or specific precision value)
          if (secondMod && typeof secondMod === 'object') {
            const secondConst = (secondMod as any).A_Const;
            if (secondConst && secondConst.ival !== undefined) {
              const secondValue = typeof secondConst.ival === 'object' ?
                (secondConst.ival.ival !== undefined ? secondConst.ival.ival : 0) :
                secondConst.ival;

              if (firstValue === 32767 && secondValue >= 0) {
                return `(${secondValue})`;
              }
              if (intervalFields[firstValue] && secondValue >= 0) {
                return `${intervalFields[firstValue]}(${secondValue})`;
              }
            }
          }
        }
      }
    }

    const fieldSpecs = mods.map(mod => {
      if (mod && typeof mod === 'object') {
        const aConst = (mod as any).A_Const;
        if (aConst && aConst.ival !== undefined) {
          const ivalValue = typeof aConst.ival === 'object' ? aConst.ival.ival : aConst.ival;
          if (ivalValue !== undefined) {
            return intervalFields[ivalValue] || ivalValue.toString();
          }
        }
      }
      const result = this.visit(mod, context);
      return result || '';
    }).filter(Boolean);

    return fieldSpecs.length > 0 ? fieldSpecs.join(' ') : null;
  }

  private formatTypeMods(typmods: t.Node[], context: DeparserContext): string | null {
    if (!typmods || typmods.length === 0) {
      return null;
    }

    const mods = ListUtils.unwrapList(typmods);
    const filteredMods = mods.filter(mod => {
      if (mod && typeof mod === 'object') {
        const aConst = (mod as any).A_Const;
        if (aConst && aConst.ival) {
          // Handle both direct number and nested object structures
          const ivalValue = typeof aConst.ival === 'object' ? aConst.ival.ival : aConst.ival;
          if (ivalValue === 32767) {
            return false;
          }
        }
      }
      return true;
    });

    if (filteredMods.length === 0) {
      return null;
    }

    return filteredMods.map(mod => {
      return this.deparse(mod, context);
    }).join(', ');
  }

  private formatSingleTypeMod(typemod: number, typeName: string): string | null {

    switch (typeName) {
    case 'varchar':
    case 'bpchar':
    case 'char':
      if (typemod > 4) {
        return (typemod - 64).toString();
      }
      break;
    case 'numeric':
    case 'decimal':
      if (typemod > 4) {
        const modValue = typemod - 4;
        const precision = (modValue >> 16) & 0xFFFF;
        const scale = modValue & 0xFFFF;
        if (scale > 0) {
          return `${precision},${scale}`;
        } else {
          return precision.toString();
        }
      }
      break;
    case 'time':
    case 'timetz':
    case 'timestamp':
    case 'timestamptz':
    case 'interval':
      if (typemod >= 0) {
        return typemod.toString();
      }
      break;
    }

    return null;
  }
}
