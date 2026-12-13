// Differential runs of a module of (i32) -> i32 functions: a list of calls, run in order on one instance, gives a list
// of outcomes (a value or a trap's message); the reference interpreter's outcomes are what every other way of running
// the module must give: the interpreter after IR passes (strict bounds mode, tk.std.verifySSA), and natively in both
// builds (x86-64, through a generated spec script and the spec host, every compile verified).

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/compile.ts';
import { instantiate } from '@go-go-golems/ctk-run';
import { Trap } from '@go-go-golems/ctk-mid';
import { runScript } from '../src/spec/runner.ts';
import { runScriptNative } from '../src/spec/native.ts';
import { buildHost } from '@go-go-golems/ctk-run/native';
import { testOut } from './out.ts';

export type Calls = [fn: string, arg: number][];
export type Outcome = { value: number } | { trap: string };

/** the outcomes of the calls on one instance of a compiled module */
export function outcomes(c: ReturnType<typeof compile>, calls: Calls): Outcome[] {
  const inst = instantiate(c);
  return calls.map(([f, x]) => {
    try {
      return { value: inst.invoke(f, [x | 0])[0] as number };
    } catch (e) {
      if (e instanceof Trap) return { trap: e.message };
      throw e;
    }
  });
}

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Run the calls as a spec script (out/<checks mode>/test-<name>/<name>.json) with the reference outcomes as assertions: on the
 * interpreter after the legalizations (`bounds,checks` by default), and natively, plain and checked (`opt` false: without
 * the IR optimizations). Every assertion must pass.
 */
export async function scriptAgrees(name: string, bytes: Uint8Array, calls: Calls, expected: Outcome[], legalize = ['bounds', 'checks'], opt?: boolean): Promise<void> {
  const dir = testOut(`test-${name}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.wasm`), bytes);
  const commands: unknown[] = [{ type: 'module', line: 1, filename: `${name}.wasm` }];
  calls.forEach(([f, x], i) => {
    const action = { type: 'invoke', field: f, args: [{ type: 'i32', value: String(x >>> 0) }] };
    const o = expected[i];
    commands.push(
      'value' in o
        ? { type: 'assert_return', line: i + 2, action, expected: [{ type: 'i32', value: String(o.value >>> 0) }] }
        : { type: 'assert_trap', line: i + 2, action, text: o.trap, expected: [] },
    );
  });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ commands }));
  const ri = runScript(name, { suite: 'v2', dir, legalize });
  assert.deepEqual(ri.failures, []);
  const work = testOut('native');
  const host = buildHost(work);
  for (const checked of [false, true]) {
    const r = await runScriptNative(name, { suite: 'v2', dir, checked, work: join(dir, checked ? 'checked' : 'plain'), libDir: work, host, verify: true, opt });
    assert.deepEqual(r.failures, [], checked ? 'checked build' : 'plain build');
    assert.equal(r.passed, calls.length + 1);
  }
}
