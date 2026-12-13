import { build } from 'esbuild';
import { resolve } from 'node:path';
import { runtimeSources } from '../../src/rtq/sources.ts';
import { decimalTables } from '../../src/decimal-tables.ts';

// Pack host files and decimal tables once. The native program has no module loader.
export async function bundle(entry) {
  const tables = Object.entries(decimalTables).map(([name, make]) => [name, String.fromCharCode(...make())]);
  const built = await build({ stdin: { contents: entry, resolveDir: resolve(import.meta.dirname, '../../src') },
    logOverride: { bigint: 'silent' }, write: false, conditions: ['ctk-source'], platform: 'browser', bundle: true,
    format: 'iife', target: 'es2019', plugins: [{name: 'resources', setup(b) {
      b.onLoad({filter: /\/rtq\/sources\.ts$/}, () => ({
        contents: 'export function runtimeSources(){return ' + JSON.stringify(runtimeSources()) + '}'
      }));
      b.onLoad({filter: /\/decimal-tables\.ts$/}, () => ({
        contents: `export const decimalTables = {};
          for (const [name, s] of ${JSON.stringify(tables)}) {
            decimalTables[name] = () => {
              const a = new Uint8Array(s.length);
              for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
              return a;
            };
          }`
      }));
    }}] });
  return built.outputFiles[0].text;
}
