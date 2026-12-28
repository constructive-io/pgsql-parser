type StringNode = { String?: { sval?: string; str?: string } };

// The text of a String node; '' for anything else
export function nameOf(node: unknown): string {
  const value = (node as StringNode | undefined)?.String;
  return value?.sval || value?.str || '';
}

// The text of each String node in a name list, skipping non-names
export function namesOf(nodes: unknown[] | undefined): string[] {
  return (nodes ?? []).map(nameOf).filter(Boolean);
}

// The sval of a String or string A_Const node, wrapped ({ String: ... }) or bare
export function stringValue(node: unknown): unknown {
  if (!node || typeof node !== 'object') {
    return undefined;
  }
  const values = Object.values(node);
  const data = values.length === 1 && typeof values[0] === 'object' ? values[0] : node;
  const value = data?.sval;
  return value && typeof value === 'object' ? value.sval : value;
}
