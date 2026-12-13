import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';

test('browser bundle compiles and runs a function with the same bytecode keys as Node', async () => {
  const { outputFiles } = buildSync({
    absWorkingDir: import.meta.dirname,
    entryPoints: ['@go-go-golems/ctk-js/browser'],
    conditions: ['ctk-source'],
    bundle: true, platform: 'browser', format: 'iife', globalName: 'CTK', write: false,
  });
  const api: typeof import('../src/browser.ts') = runInNewContext(outputFiles[0].text + '\nCTK');
  const bytes = [0, 1, 128, 255];
  const hex = createHash('sha256').update(Uint8Array.from(bytes)).digest('hex');
  assert.equal(api.functionKey('price', bytes), 'price#' + hex.slice(0, 12));
  const { program, refused } = api.compileSource('function twice(x) { return x + x } return twice(21)');
  assert.equal(refused.length, 0);
  const { module, skipped } = api.translate(program);
  assert.equal(skipped.length, 0);
  assert.equal(new api.HostRuntime(module).main(), 42);
  const pkg = api.compileModules('app', {
    app: 'import {add} from "./math"; export const total = add(20, 22)',
    math: 'export function add(a,b) { return a+b }',
  });
  assert.equal(new api.ModuleSession(pkg).run().total, 42);
  const app = api.compileModules('main.js', {
    'main.js': `
      import {Source} from "./source.js"
      export async function collect() {
        const {format} = await import("./view.js")
        const rows = []
        for await (const n of new Source().read()) rows.push(format\`row \${n}\`)
        return rows.join(", ")
      }
    `,
    'source.js': `
      class Base { *items() { yield 1; yield 2 } }
      export class Source extends Base {
        #start = 40
        async *read() { for (const n of super.items()) yield await (this.#start + n) }
      }
    `,
    'view.js': 'export const format = (parts, n) => parts[0] + n',
  });
  const session = new api.ModuleSession(structuredClone(app));
  assert.equal(await session.run().collect(), 'row 41, row 42');
});
