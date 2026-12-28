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
