import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadModule, parseSync } from 'libpg-query';

import { deparseSync } from '../../src';

const fixturePath = resolve(__dirname, '../../../../__fixtures__/generated/generated.json');
const suffixes = [' "Xy', '--zq', '/*zq', ';zq'];

type Path = (string | number)[];

function walkStrings(
  value: unknown,
  visit: (key: string, path: Path) => void,
  path: Path = [],
  tag = '',
  owner = '',
  route = '',
): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => walkStrings(item, visit, [...path, i], tag, owner, route));
  } else if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value);
    if (fields.length === 1 && /^[A-Z]/.test(fields[0][0])) {
      const [[type, node]] = fields;
      walkStrings(node, visit, [...path, type], type, tag + route);
      return;
    }
    for (const [field, child] of fields) {
      const childPath = [...path, field];
      if (typeof child === 'string') {
        const context = ['A_Const', 'DefElem', 'String'].includes(tag) ? owner + '/' : '';
        visit(context + tag + route + '.' + field, childPath);
      } else if (child !== null && typeof child === 'object') {
        walkStrings(child, visit, childPath, tag, owner, route + '.' + field);
      }
    }
  }
}

function hasUnquotedSuffix(sql: string, suffix: string): boolean {
  const text = sql.toLowerCase();
  const marker = suffix.toLowerCase();
  const tokens = /(?<quoted>[eE]'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|(\$(?:[a-z_][a-z_0-9]*)?\$)[\s\S]*?\2)|--[^\r\n]*|\/\*[\s\S]*?\*\/|[a-z_\u0080-\uffff][\w$\u0080-\uffff]*/gi;
  const quoted = Array.from(sql.matchAll(tokens)).filter(match => match.groups?.quoted);
  for (let i = text.indexOf(marker); i !== -1; i = text.indexOf(marker, i + marker.length)) {
    if (!quoted.some(match => i > match.index && i + marker.length < match.index + match[0].length)) {
      return true;
    }
  }
  return false;
}

it('keeps AST string mutations inside quoted SQL values', async () => {
  await loadModule();
  const fixtures: Record<string, string> = JSON.parse(readFileSync(fixturePath, 'utf8'));
  type Tree = ReturnType<typeof parseSync>;
  const samples = new Map<string, { path: Path; tree: Tree; sampleSql: string }>();
  for (const sampleSql of Object.values(fixtures)) {
    const tree = parseSync(sampleSql);
    walkStrings(tree, (key, path) => {
      if (!samples.has(key)) {
        samples.set(key, { path, tree, sampleSql });
      }
    });
  }

  expect(samples.size).toBeGreaterThanOrEqual(600);
  const unquoted: { field: string; sampleSql: string; suffix: string }[] = [];
  for (const [key, { path, tree, sampleSql }] of samples) {
    for (const suffix of suffixes) {
      const edited = structuredClone(tree);
      const parent = path.slice(0, -1).reduce<any>((node, part) => node[part], edited);
      parent[path[path.length - 1]] += suffix;
      let sql: string;
      try {
        sql = deparseSync(edited);
      } catch {
        continue;
      }
      if (hasUnquotedSuffix(sql, suffix)) {
        unquoted.push({ field: key, sampleSql, suffix });
      }
    }
  }
  expect(unquoted).toEqual([]);
}, 30_000);
