import { build } from 'esbuild';
import { resolve } from 'node:path';
import { runtimeSources } from '../../../../../../apps/js/src/rtq/sources.ts';

export const files = runtimeSources();
export const input = 'function twice(x) { return x+x; } console.log(twice(21))';

export async function bundle(entry) {
  const built = await build({ stdin: { contents: entry, resolveDir: resolve('apps/js/src') },
    logOverride: { bigint: 'silent' }, write: false, conditions: ['ctk-source'], platform: 'browser', bundle: true,
    format: 'iife', target: 'es2019', plugins: [{name: 'runtime-sources', setup(b) {
      b.onLoad({filter: /\/rtq\/sources\.ts$/}, () => ({
        contents: 'export function runtimeSources(){return ' + JSON.stringify(files) + '}'
      }));
    }}] });
  return built.outputFiles[0].text;
}
