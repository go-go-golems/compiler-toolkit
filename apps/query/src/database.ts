// database.ts — a database given as JSON: an object with one entry per table, each an array of rows, each row an
// array of the table's column values in declaration order. A table left out is empty. Values are checked against the
// catalog: INT a safe integer, FLOAT a number, STRING a string, BOOL a boolean, NULL only in a nullable column, and a
// primary key unique.
import type { Catalog, Database, Value } from './model.ts';

export function readDatabase(catalog: Catalog, data: unknown): Database {
  const fail = (message: string): never => {
    throw new Error(`data: ${message}`);
  };
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('expected an object of tables');
  const input = data as Record<string, unknown>;
  for (const name of Object.keys(input)) if (!Object.hasOwn(catalog.tables, name)) fail(`unknown table ${name}`);
  const out: Record<string, (readonly Value[])[]> = {};
  for (const table of Object.values(catalog.tables)) {
    const rows = input[table.name] ?? [];
    if (!Array.isArray(rows)) fail(`table ${table.name}: expected an array of rows`);
    const keys = new Set<string>();
    const keyAt = (table.key ?? []).map(k => table.columns.findIndex(c => c.name === k));
    out[table.name] = (rows as unknown[]).map((row, i) => {
      const at = `table ${table.name}, row ${i + 1}`;
      if (!Array.isArray(row) || row.length !== table.columns.length)
        fail(`${at}: expected an array of ${table.columns.length} values (${table.columns.map(c => c.name).join(', ')})`);
      const values = row as unknown[];
      table.columns.forEach((c, j) => {
        const v = values[j];
        const ok =
          v === null
            ? c.nullable
            : c.type === 'int'
              ? Number.isSafeInteger(v)
              : c.type === 'float'
                ? typeof v === 'number' && Number.isFinite(v)
                : c.type === 'string'
                  ? typeof v === 'string'
                  : typeof v === 'boolean';
        if (!ok) fail(`${at}: column ${c.name} is ${c.type.toUpperCase()}${c.nullable ? '' : ' NOT NULL'}, got ${JSON.stringify(v)}`);
      });
      if (keyAt.length) {
        const k = JSON.stringify(keyAt.map(j => values[j]));
        if (keys.has(k)) fail(`${at}: duplicate key ${k}`);
        keys.add(k);
      }
      return values as Value[];
    });
  }
  return out;
}
