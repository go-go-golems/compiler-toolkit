/** Symbol names follow module function indices, including imports. */
export function assemblyIndex(text: string, names: string[]): Record<string, number> {
  const index: Record<string, number> = Object.create(null);
  const lines = text.split('\n');
  const sym = new Map<string, string>();
  names.forEach((n, i) => {
    sym.set(`__ctkw_f${i}:`, n);
    sym.set(`f${i}:`, n);
    sym.set(`${n}:`, n);
  });
  lines.forEach((l, k) => {
    const n = sym.get(l.trim());
    if (n && index[n] === undefined) index[n] = k;
  });
  return index;
}
