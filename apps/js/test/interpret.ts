// interpret.ts — a corpus program run on the ign interpreter with a console that collects what it prints, optionally
// with its compiled code first (CTK-JS-002's tier).
import assert from 'node:assert/strict';
import { Console } from 'node:console';
import { Writable } from 'node:stream';
import { tk } from '@go-go-golems/compiler-toolkit';
import { HostRuntime, compileProgram, importProgram, translate } from '../src/index.ts';
import type { EngineName, Tier } from '../src/index.ts';

/** run a translated program with a console that collects what it prints; `compiled`: with its compiled code first, on
 * this engine (CTK-JS-002's tier: int32 versions, then generic versions); `source`: the program's source, from which
 * CTK-JS-001 recovers constants */
export function interpret(listing: string, compiled: false | EngineName = false, configure?: (rt: HostRuntime, tier: Tier | null) => void, opts: { int32?: boolean; source?: string } = {}): { out: string; runtime: HostRuntime; tier: Tier | null } {
  const int32 = opts.int32 !== false;
  const { module, skipped } = translate(importProgram(listing, opts.source));
  assert.deepEqual(skipped.map(s => s.error.message), []);
  module.apply(tk.std.verifySSA);
  let out = '';
  const sink = new Writable({
    write(chunk, _encoding, done) {
      out += chunk;
      done();
    },
  });
  const runtime = new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } }));
  const tier = compiled ? compileProgram(module, { engine: compiled, int32 }) : null;
  if (tier) runtime.compiled = tier.compiled;
  configure?.(runtime, tier);
  try {
    runtime.runMain(text => (out += text));
  } finally {
    tier?.close();
  }
  return { out, runtime, tier };
}

