import * as t from '@pgsql/types';


export function validateOptionName(value: string, names: readonly string[]): void {
  if (!names.includes(value)) {
    throw new Error('Invalid option name');
  }
}

export function keywordValue(value: unknown, allowed: readonly string[], label: string): string {
  const keyword = typeof value === 'string' ? value.toUpperCase() : '';
  if (!allowed.includes(keyword)) {
    throw new Error(`Invalid ${label}`);
  }
  return keyword;
}

export function keywordFor(value: unknown, keywords: Readonly<Record<string, string>>, label: string): string {
  if (typeof value !== 'string' || !Object.hasOwn(keywords, value)) {
    throw new Error(`Invalid ${label}`);
  }
  return keywords[value];
}

const persistenceKeywords = { p: '', t: 'TEMPORARY', u: 'UNLOGGED' };

export function persistenceKeyword(relation: t.RangeVar | undefined): string {
  return keywordFor(relation?.relpersistence || 'p', persistenceKeywords, 'relation persistence');
}

const sortDirectionKeywords = { SORTBY_DEFAULT: '', SORTBY_ASC: 'ASC', SORTBY_DESC: 'DESC' };
const sortNullsKeywords = { SORTBY_NULLS_DEFAULT: '', SORTBY_NULLS_FIRST: 'NULLS FIRST', SORTBY_NULLS_LAST: 'NULLS LAST' };

export function sortDirectionKeyword(direction: string | undefined): string {
  return keywordFor(direction ?? 'SORTBY_DEFAULT', sortDirectionKeywords, 'sort direction');
}

export function sortNullsKeyword(nulls: string | undefined): string {
  return keywordFor(nulls ?? 'SORTBY_NULLS_DEFAULT', sortNullsKeywords, 'nulls ordering');
}
