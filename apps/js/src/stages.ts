// stages.ts — what the whole-program compiler did to each of a program's functions, stage by stage, written for
// trace-repl (CTK-JS-TRACE-REPL; trace-repl's TRACE-002 design-doc 01 §6). trace-repl's v8 domain reads what V8 did to
// the same program (TurboFan's phases, the feedback, the inline caches, the deopts) and keys every record by the
// bytecode instruction it belongs to. This file keys our records the same way, so one query can put, for each
// instruction, V8's feedback and TurboFan's operation beside the op we compiled it to.
//
// The format, `ctk-stages/1`, one JSON document per program:
//
//   functions  one per function of the program (with a selection: the selected ones, and those their sites name):
//              `key` (BytecodeFunction.key: name#digest of its bytecode, the key
//              trace-repl computes from V8's listing), our `id`, its name, whether it is the program's top level,
//              whether it compiled, and its instructions
//              (offset and text as V8 prints them: the sites a stage's ops name)
//   stages     one per function per step that changed it, in order: `track` (ign, tjs, mid or optional native), the step's
//              `name` (translate; speculate-whole; `lower`, then each of mid's passes that changed it: `inline`, `gvn`,
//              …), the function's `key`, and its `ops`
//   events     `refused`: a function the whole-program compiler does not compile, why, and the op it stopped at (with
//              a selection: the selected functions' refusals)
//
// An op is `{id, ref, op, block, args, attrs, label, site}`. `site` is `<function key>@<bytecode offset>`, the site key
// trace-repl gives the same instruction, or null. ign's ops carry their instruction (`b.loc` in translate.ts); the
// lowerings to tjs and mid copy it onto what they build, and a pass that rewrites a value names the value it replaces
// (`origin`), so an op's site is the first `loc` found from the op back through its origins. An inlined op keeps the
// instruction of the function it came from; the copy of a runtime builtin inlined at a call, and the root-stack stores
// and reloads around a call, have the call as their origin (mid's inline.ts and gcroots.ts), so they are charged to
// the call's instruction.

import { createHash } from 'node:crypto';
import { tk, Value } from '@go-go-golems/compiler-toolkit';
import type { Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { nativeCalls } from './native-costs.ts';
import { V8_VERSION } from './bytecodes.ts';
import { printInstr } from './decode.ts';
import type { IgnIR } from './ir.ts';
import type { Program } from './program.ts';
import { callName, directName } from './whole/abi.ts';
import { compileWhole } from './whole/link.ts';
import type { Profile } from './profile.ts';

export const STAGES_FORMAT = 'ctk-stages/1';

export type Track = 'ign' | 'tjs' | 'mid' | 'native';

export interface StageOp {
  /** its position in the function at this stage */
  id: number;
  /** the name the printed IR gives it (`%9`), or its op for a value without a result */
  ref: string;
  op: string;
  block: string;
  args: string[];
  attrs: Record<string, unknown>;
  /** the op as the IR prints it */
  label: string;
  /** `<function key>@<bytecode offset>`, or null when no instruction is known */
  site: string | null;
}

export interface Stage {
  /** the order of the stages, across functions */
  seq: number;
  track: Track;
  /** the step: translate, speculate-whole, or a mid pass */
  name: string;
  /** the function's key */
  fn: string;
  ops: StageOp[];
}

export interface StageFunction {
  key: string;
  id: string;
  name: string;
  /** the program's top-level code (the function the capture marked) */
  top: boolean;
  compiled: boolean;
  /** the function's bytecode instructions: the sites */
  instructions: { offset: number; text: string }[];
}

export interface StageEvent {
  kind: 'refused';
  /** the step that refused it */
  type: 'translate' | 'speculate-whole';
  fn: string;
  site: string | null;
  reason: string;
}

export interface StagesFile {
  format: typeof STAGES_FORMAT;
  v8: string;
  producer: { tool: string };
  program: { file: string | null; sha256: string | null; bytes: number | null };
  listing: { sha256: string; bytes: number };
  functions: StageFunction[];
  stages: Stage[];
  events: StageEvent[];
}

export interface StagesInput {
  program: Program;
  module: ModuleOf<IgnIR>;
  /** the functions translate.ts could not translate, with why */
  skipped: { fn: string; error: Error }[];
  listing: string;
  /** the program's text and file name, when known */
  source?: { file: string; text: string };
  /** only these functions (our ids or keys); default: all */
  fns?: readonly string[];
  /** compile with this profile (CTK-JS-014): the speculated code, guards and generic regions */
  profile?: Profile;
  /** Opt in to running this program under Callgrind. Check native stdout against this string. */
  nativeExpected?: string;
  /** false: compile without inline caches (CTK-JS-007's --no-ics), the generic builtins' calls */
  ics?: boolean;
}

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

/** Compile the program whole, as `run --whole` does, and record each of its functions after every step. */
export function recordStages(input: StagesInput): StagesFile {
  const { program, module } = input;
  const byId = new Map<string, string>();
  for (const f of program.functions.values()) byId.set(f.id, f.key);
  const keyOf = (id: string): string => byId.get(id) ?? id;
  const wanted = (id: string): boolean => !input.fns || input.fns.includes(id) || input.fns.includes(keyOf(id));
  /** a loc's `where` is `<our id>@<offset>` for an instruction of the program (a runtime builtin's is not); the site
   * is the same instruction under the shared key */
  const siteOf = (where: string): string | null => {
    const at = where.lastIndexOf('@');
    const key = byId.get(where.slice(0, at));
    if (at < 0 || key === undefined || !/^\d+$/.test(where.slice(at + 1))) return null;
    return `${key}@${where.slice(at + 1)}`;
  };
  let seq = 0;
  const stages: Stage[] = [];
  const add = (track: Track, name: string, id: string, ops: StageOp[]) => stages.push({ seq: seq++, track, name, fn: keyOf(id), ops });

  // ign: the bytecode as SSA, as translate.ts made it
  for (const f of module.fns) if (wanted(f.name)) add('ign', 'translate', f.name, opsOf(f, siteOf));

  // tjs and mid: the whole program, then mid's optimizer, with every step on our functions recorded
  const mids = new Map<string, string>();
  // a function with a direct entry (CTK-JS-013) has its body there, and `f#call` is the adapter that unpacks the
  // uniform arguments: its stages are the direct entry's
  for (const f of module.fns) if (wanted(f.name)) mids.set(callName(f.name), f.name).set(directName(f.name), f.name);
  const recorder = tk.instruments.trace<{ text: string; ops: StageOp[] }>({
    fns: [...mids.keys()],
    print: fn => ({ text: String(fn), ops: opsOf(fn, siteOf) }),
    same: (a, b) => a.text === b.text,
  });
  const whole = tk.instrument(recorder, () => {
    const p = compileWhole(module, { ...(input.profile ? { profile: input.profile } : {}), ...(input.ics === false ? { ics: false } : {}) });
    optimizeMid(p.ir);
    return p;
  });
  for (const f of whole.tjs.fns) if (wanted(f.name)) add('tjs', 'speculate-whole', f.name, opsOf(f, siteOf));
  // the trace's first step of a function is `input`: the mid compileWhole made of it (lowered from tjs, the root
  // stack kept), before mid's optimizer
  const direct = new Set(recorder.steps.filter(s => s.fn.endsWith('#direct')).map(s => mids.get(s.fn)));
  for (const s of recorder.steps) {
    const id = mids.get(s.fn);
    if (id !== undefined && direct.has(id) && s.fn === callName(id)) continue;
    if (id !== undefined && s.changed && s.ir) add('mid', s.pass === 'input' ? 'lower' : s.pass, id, s.ir.ops);
  }

  const compiled = new Set(whole.compiled);
  if (input.nativeExpected !== undefined) {
    const memo = new Map<Value<any>, string | null>();
    const { calls } = nativeCalls(whole, input.nativeExpected, v => siteOfValue(v, siteOf, memo));
    for (const f of program.functions.values()) {
      if (wanted(f.id) && compiled.has(f.id)) add('native', 'callgrind', f.id, calls.get(f.key) ?? []);
    }
  }

  // refusals of the selected functions only, as their stages are
  const events: StageEvent[] = [];
  for (const s of input.skipped)
    if (wanted(s.fn)) events.push({ kind: 'refused', type: 'translate', fn: keyOf(s.fn), site: null, reason: s.error.message });
  for (const [id, why] of whole.rejected) {
    if (!wanted(id)) continue;
    const loc = whole.rejectedAt.get(id);
    events.push({ kind: 'refused', type: 'speculate-whole', fn: keyOf(id), site: loc ? siteOf(loc.where) : null, reason: why });
  }
  // the functions: the selected ones, and every other one a recorded site names (an op of a selected function inlined
  // from another keeps that function's instruction), so that no site names a function the file does not list
  const listed = new Set<string>();
  for (const f of program.functions.values()) if (wanted(f.id)) listed.add(f.key);
  const named = (site: string | null) => site !== null && listed.add(site.slice(0, site.lastIndexOf('@')));
  for (const st of stages) for (const o of st.ops) named(o.site);
  for (const e of events) named(e.site);
  return {
    format: STAGES_FORMAT,
    v8: V8_VERSION,
    producer: { tool: 'compiler-toolkit apps/js' },
    program: input.source
      ? { file: input.source.file, sha256: sha256(input.source.text), bytes: Buffer.byteLength(input.source.text) }
      : { file: null, sha256: null, bytes: null },
    listing: { sha256: sha256(input.listing), bytes: Buffer.byteLength(input.listing) },
    functions: [...program.functions.values()]
      .filter(f => listed.has(f.key))
      .map(f => ({ key: f.key, id: f.id, name: f.name, top: f === program.root, compiled: compiled.has(f.id), instructions: f.instrs.map(i => ({ offset: i.offset, text: printInstr(i) })) })),
    stages,
    events,
  };
}

/** a function's ops, each with its site */
function opsOf(fn: Fn<any>, siteOf: (where: string) => string | null): StageOp[] {
  const out: StageOp[] = [];
  const memo = new Map<Value<any>, string | null>();
  for (const b of fn.blocks)
    for (const v of b.values() as Value<any>[]) {
      out.push({
        id: out.length,
        ref: v.ref,
        op: v.kind,
        block: b.name,
        args: v.args.map(a => a.ref),
        attrs: jsonAttrs(v.attrs as Record<string, unknown>),
        label: String(v),
        site: siteOfValue(v, siteOf, memo),
      });
    }
  return out;
}

/** the first loc from the value back through its origins, breadth first */
export function siteOfValue(v: Value<any>, siteOf: (where: string) => string | null, memo: Map<Value<any>, string | null>): string | null {
  if (memo.has(v)) return memo.get(v)!;
  const seen = new Set<Value<any>>([v]);
  let frontier: Value<any>[] = [v];
  let site: string | null = null;
  for (let depth = 0; depth < 64 && frontier.length && site === null; depth++) {
    const next: Value<any>[] = [];
    for (const x of frontier) {
      if (x.loc) {
        site = siteOf(x.loc.where);
        if (site !== null) break;
      }
      for (const o of x.origin()) if (o instanceof Value && !seen.has(o)) (seen.add(o), next.push(o));
    }
    frontier = next;
  }
  memo.set(v, site);
  return site;
}

/** attributes as JSON: numbers, strings and booleans as they are; a bigint as its text; anything else as JSON or text */
function jsonAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(attrs)) {
    if (x === undefined || typeof x === 'function') continue;
    if (x === null || typeof x === 'number' || typeof x === 'string' || typeof x === 'boolean') out[k] = x;
    else if (typeof x === 'bigint') out[k] = `${x}n`;
    else {
      try {
        out[k] = JSON.parse(JSON.stringify(x, (_, y) => (typeof y === 'bigint' ? `${y}n` : y)));
      } catch {
        out[k] = String(x);
      }
    }
  }
  return out;
}
