// spec/runner.ts — runs the official spec tests, converted to JSON scripts by wabt's wast2json (`.json` plus one
// `.wasm` per module), on mid's interpreter. The scripts are read in place from the directory `npm run spec:fetch`
// fills (spec/data.ts). Every command kind is run: module, register, action, assert_return (with the nan:canonical and
// nan:arithmetic classes), assert_trap, assert_exhaustion, assert_invalid, assert_malformed, assert_unlinkable and
// assert_uninstantiable. Modules given in the text format (assert_malformed/assert_invalid with module_type "text")
// test a text parser, which we do not have: they are skipped.
//
// v128 values are given per lane (`lane_type` i8 … f64, one unsigned decimal string per lane, floats as bits) and
// compared lane by lane, with the NaN classes per float lane.
//
// An engine may refuse a valid module it cannot run (a backend without SIMD): its `compile` throws an UnsupportedError.
// That module, and every command on its instance, counts as "unsupported", not as passed or failed.
//
// A refusal (malformed, invalid, unlinkable, a trap) must match the expected message: the message we give must start
// with the script's text, after mapping Wasm 1.0's older names to 2.0's, and the three messages for a module that
// ends too early are one class. A refusal with another message still passes (the module was refused, which is what
// the assertion is for), but is counted and listed as a message mismatch.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { join } from 'node:path';
import { CompileError, UnsupportedError, WASM1, WASM2, WASM3, Trap, WasmException, isNaN32, isNaN64, fromLanes, isV128, lanes, LEGALIZATIONS, Mid, verifyMid } from '@go-go-golems/ctk-mid';
import type { Features, Lane, Shape, V128, MidProgram } from '@go-go-golems/ctk-mid';
import { compile } from '../compile.ts';
import { ExternRef, Global, LinkError, Memory, Table, hostFunc, instantiate } from '@go-go-golems/ctk-run';
import type { Extern, Instance } from '@go-go-golems/ctk-run';
import { specDir as v12Dir } from './data.ts';
import { EH_DATA, ehDir } from './ehdata.ts';
import { readModule } from './modules.ts';

/** the suites: the spec at Wasm 1.0 (v1) and 2.0 (v2), and the exception-handling proposal's scripts (eh, ehdata.ts) */
export type SpecSuite = 'v1' | 'v2' | 'eh';
export const SUITES: readonly SpecSuite[] = ['v1', 'v2', 'eh'];
/** the features a suite's modules are decoded with: v1 and v2 keep their own rules (a byte EH gave a meaning was
 * malformed in 2.0) */
export const FEATURES: Record<SpecSuite, Features> = { v1: WASM1, v2: WASM2, eh: WASM3 };

/** the directory of a suite's scripts and modules; throws, saying how to fetch them, when they are not there */
export function specDir(suite: SpecSuite): string {
  if (suite !== 'eh') return v12Dir(suite);
  const dir = ehDir();
  if (!existsSync(join(dir, 'complete'))) throw new Error(`no exception-handling scripts in ${dir}: run \`npm run spec:fetch-eh -w apps/wasm\` (or set CTK_EH_SPEC_DIR)`);
  return dir;
}

/** the scripts of a suite that are outside the design's scope, with the reason */
export function outOfScope(_suite: SpecSuite, _file: string): string | null {
  return null; // none since SIMD (CTK-009 S1)
}

/** a suite's scripts; the eh suite's from its fixed list, so that listing needs no data (the gate lists before it
 * fetches) */
export function listScripts(suite: SpecSuite): string[] {
  if (suite === 'eh') return [...EH_DATA.scripts];
  return readdirSync(specDir(suite))
    .filter(f => f.endsWith('.json'))
    .map(f => f.slice(0, -5))
    .sort();
}

export interface ScriptResult {
  name: string;
  passed: number;
  failed: number;
  skipped: number;
  /** modules the engine refused as unsupported, and the commands on their instances */
  unsupported: number;
  mismatches: number;
  failures: string[];
  notes: string[];
}

// Wasm 1.0's scripts name some errors as the reference interpreter did then
const ALIASES: Record<string, string> = {
  'invalid UTF-8 encoding': 'malformed UTF-8 encoding',
  'zero flag expected': 'zero byte expected',
  'invalid mutability': 'malformed mutability',
  'invalid section id': 'malformed section id',
  'invalid value type': 'malformed value type',
};
const TRUNCATED = ['unexpected end', 'unexpected end of section or function', 'length out of bounds'];
export function messageMatches(actual: string, expected: string): boolean {
  const e = ALIASES[expected] ?? expected;
  if (actual.startsWith(e)) return true;
  return TRUNCATED.includes(e) && TRUNCATED.some(t => actual.startsWith(t));
}

/** the spectest host module (the spec interpreter's): globals 666, a table, a memory, print functions */
export function spectest(): Map<string, Extern> {
  const exports = new Map<string, Extern>();
  const g = (name: string, type: 'i32' | 'i64' | 'f32' | 'f64', value: unknown) =>
    exports.set(name, { kind: 'global', value: new Global({ type, mutable: false }, value) });
  g('global_i32', 'i32', 666);
  g('global_i64', 'i64', 666n);
  g('global_f32', 'f32', 0x4426a666); // 666.6
  g('global_f64', 'f64', 0x4084d4cccccccccdn); // 666.6
  exports.set('table', { kind: 'table', value: new Table('funcref', { min: 10, max: 20 }) });
  exports.set('memory', { kind: 'memory', value: new Memory({ min: 1, max: 2 }) });
  const print = (name: string, params: ('i32' | 'i64' | 'f32' | 'f64')[]) =>
    exports.set(name, { kind: 'func', value: hostFunc({ params, results: [] }, () => []) });
  print('print', []);
  print('print_i32', ['i32']);
  print('print_i64', ['i64']);
  print('print_f32', ['f32']);
  print('print_f64', ['f64']);
  print('print_i32_f32', ['i32', 'f32']);
  print('print_f64_f64', ['f64', 'f64']);
  return exports;
}

export interface JsonValue {
  type: string;
  /** v128: the type of the lanes in `value` (i8, i16, i32, i64, f32, f64) */
  lane_type?: string;
  value?: string | string[];
}
export interface Action {
  type: 'invoke' | 'get';
  module?: string;
  field: string;
  args?: JsonValue[];
}
export interface Command {
  type: string;
  line: number;
  filename?: string;
  name?: string;
  as?: string;
  text?: string;
  module_type?: string;
  action?: Action;
  expected?: JsonValue[];
}

class Unsupported extends Error {}
/** the instance of a module the engine refused (UnsupportedError): commands on it count as unsupported */
const UNSUPPORTED = Symbol('unsupported');

/** the shape of a v128 value's lanes as the scripts give them */
const LANE_SHAPE: Record<string, Shape> = { i8: 'i8x16', i16: 'i16x8', i32: 'i32x4', i64: 'i64x2', f32: 'f32x4', f64: 'f64x2' };
function laneShape(v: JsonValue): Shape {
  const shape = LANE_SHAPE[v.lane_type ?? ''];
  if (!shape || !Array.isArray(v.value)) throw new Unsupported(`v128 values with lane type ${v.lane_type}`);
  return shape;
}

/** a script's value in the IR's representation */
export function parseValue(v: JsonValue): unknown {
  const s = v.value as string;
  if (v.type === 'v128') {
    const shape = laneShape(v);
    const big = shape === 'i64x2' || shape === 'f64x2';
    return fromLanes(shape, (v.value as string[]).map((x): Lane => (big ? BigInt(x) : Number(x))));
  }
  switch (v.type) {
    case 'i32':
      return Number(s) | 0;
    case 'i64':
      return BigInt.asIntN(64, BigInt(s));
    case 'f32':
      return Number(s) >>> 0;
    case 'f64':
      return BigInt(s);
    case 'externref':
      return s === 'null' ? null : ExternRef.of(s);
    case 'funcref':
    case 'exnref':
      if (s === 'null') return null;
  }
  throw new Unsupported(`values of type ${v.type}`);
}

/** a result as the failure messages show it; a v128 in the lane type the script expected (`like`), unsigned */
const show = (x: unknown, like?: JsonValue): string =>
  x === null
    ? 'null'
    : x instanceof ExternRef
      ? `ref.extern ${String(x.value)}`
      : isV128(x)
        ? `v128:${like?.lane_type ?? 'i8'}[${lanes(x, LANE_SHAPE[like?.lane_type ?? ''] ?? 'i8x16', false).join(' ')}]`
        : typeof x === 'object'
          ? 'ref.func'
          : String(x);
const showExpected = (e: JsonValue): string => (e.type === 'v128' ? `v128:${e.lane_type}[${(e.value as string[]).join(' ')}]` : String(e.value));

/** whether a v128 result matches, lane by lane: exact unsigned lanes, or a NaN class for a float lane */
export function v128Matches(actual: unknown, e: JsonValue): boolean {
  if (!isV128(actual)) return false;
  const shape = laneShape(e);
  const got = lanes(actual as V128, shape, false);
  return (e.value as string[]).every((s, i) => {
    if (s.startsWith('nan:')) return valueMatches(got[i], { type: e.lane_type!, value: s });
    return typeof got[i] === 'bigint' ? got[i] === BigInt(s) : got[i] === Number(s);
  });
}

/** whether a result matches an expected value; NaN classes and exact bits for floats */
function valueMatches(actual: unknown, e: JsonValue): boolean {
  const s = e.value as string;
  switch (e.type) {
    case 'v128':
      return v128Matches(actual, e);
    case 'f32': {
      const a = actual as number;
      if (s === 'nan:canonical') return (a & 0x7fffffff) === 0x7fc00000;
      if (s === 'nan:arithmetic') return isNaN32(a) && (a & 0x00400000) !== 0;
      return a === Number(s) >>> 0;
    }
    case 'f64': {
      const a = actual as bigint;
      if (s === 'nan:canonical') return (a & 0x7fffffffffffffffn) === 0x7ff8000000000000n;
      if (s === 'nan:arithmetic') return isNaN64(a) && (a & 0x0008000000000000n) !== 0n;
      return a === BigInt(s);
    }
    case 'externref':
      return s === 'null' ? actual === null : actual instanceof ExternRef && actual.value === s;
    case 'funcref':
      return s === 'null' ? actual === null : actual !== null && typeof actual === 'object';
    case 'exnref':
      return s === 'null' ? actual === null : actual instanceof WasmException;
  }
  return actual === parseValue(e);
}

export interface RunOptions {
  suite: SpecSuite;
  /** print each failure as it happens */
  verbose?: boolean;
  /** check every translated module with tk.std.verifySSA, and a module of mid with mid's verifier (default on) */
  verify?: boolean;
  /** legalizations (mid's legalize.ts) to apply to every module before it runs, so the interpreter checks them */
  legalize?: readonly string[];
  /** how a module is compiled: runtime.ts's compile (the IR interpreter) unless an engine gives its own */
  compile?: (bytes: Uint8Array, features: Features) => MidProgram;
  /** the directory of the script and its modules (default: the suite's, specDir) */
  dir?: string;
  /** run every valid module after Wasm → mid → Wasm (the structurizer's round trip, spec/modules.ts) */
  roundtrip?: boolean;
}

/** Run one script; never throws for a failing assertion. */
export function runScript(name: string, opts: RunOptions): ScriptResult {
  const dir = opts.dir ?? specDir(opts.suite);
  const features = FEATURES[opts.suite];
  const script = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as { commands: Command[] };
  const r: ScriptResult = { name, passed: 0, failed: 0, skipped: 0, unsupported: 0, mismatches: 0, failures: [], notes: [] };
  const registered = new Map<string, Map<string, Extern> | typeof UNSUPPORTED>([['spectest', spectest()]]);
  const named = new Map<string, Instance | typeof UNSUPPORTED>();
  let current: Instance | typeof UNSUPPORTED | null = null;
  const resolve = (module: string, field: string) => {
    const m = registered.get(module);
    if (m === UNSUPPORTED) throw new UnsupportedError(`imports from ${module}, a module the engine does not support`);
    return m?.get(field);
  };
  const load = (file: string) => {
    const c = (opts.compile ?? compile)(readModule(dir, file, features, opts.roundtrip), features);
    for (const l of opts.legalize ?? []) {
      const f = LEGALIZATIONS[l];
      if (!f) throw new Error(`no legalization '${l}' (there are: ${Object.keys(LEGALIZATIONS).join(', ')})`);
      f(c.ir);
    }
    if (opts.verify !== false) {
      c.ir.apply(tk.std.verifySSA);
      if (c.ir.ir === Mid) c.ir.apply(verifyMid);
    }
    return c;
  };

  const fail = (c: Command, what: string) => {
    r.failed++;
    const msg = `${name}:${c.line} ${c.type}: ${what}`;
    r.failures.push(msg);
    if (opts.verbose) console.log('FAIL', msg);
  };
  const refused = (c: Command, actual: string) => {
    r.passed++;
    if (!messageMatches(actual, c.text ?? '')) {
      r.mismatches++;
      r.notes.push(`${name}:${c.line} ${c.type}: expected "${c.text}", got "${actual}"`);
    }
  };
  const act = (a: Action): unknown[] => {
    const inst = a.module ? named.get(a.module) : current;
    if (inst === UNSUPPORTED) throw new UnsupportedError('a module the engine does not support');
    if (!inst) throw new Error(`no module ${a.module ?? '(current)'}`);
    if (a.type === 'get') {
      const g = inst.export(a.field);
      if (!g || g.kind !== 'global') throw new Error(`no exported global ${a.field}`);
      return [g.value.value];
    }
    return inst.invoke(a.field, (a.args ?? []).map(parseValue));
  };

  for (const c of script.commands) {
    try {
      switch (c.type) {
        case 'module': {
          current = null;
          try {
            current = instantiate(load(c.filename!), resolve);
            if (c.name) named.set(c.name, current);
            r.passed++;
          } catch (e) {
            if (!(e instanceof UnsupportedError)) fail(c, `${c.filename}: ${(e as Error).message}`);
            else {
              current = UNSUPPORTED;
              if (c.name) named.set(c.name, UNSUPPORTED);
              throw e;
            }
          }
          break;
        }
        case 'register': {
          const inst = c.name ? named.get(c.name) : current;
          if (inst) registered.set(c.as!, inst === UNSUPPORTED ? UNSUPPORTED : inst.exports);
          break;
        }
        case 'action':
          act(c.action!);
          r.passed++;
          break;
        case 'assert_return': {
          const got = act(c.action!);
          const exp = c.expected ?? [];
          if (got.length === exp.length && exp.every((e, i) => valueMatches(got[i], e))) r.passed++;
          else
            fail(
              c,
              `${c.action!.field}(${(c.action!.args ?? []).map(showExpected).join(', ')}) = [${got.map((g, i) => show(g, exp[i])).join(', ')}], expected [${exp.map(showExpected).join(', ')}]`,
            );
          break;
        }
        case 'assert_exception':
          try {
            act(c.action!);
            fail(c, `${c.action!.field} returned, expected an exception`);
          } catch (e) {
            if (e instanceof WasmException) r.passed++;
            else if (e instanceof Unsupported || e instanceof UnsupportedError) throw e;
            else fail(c, `${c.action!.field} threw ${String(e)}, expected an exception`);
          }
          break;
        case 'assert_trap':
        case 'assert_exhaustion':
          try {
            const got = act(c.action!);
            fail(c, `${c.action!.field} returned [${got.map(g => show(g)).join(', ')}], expected a trap "${c.text}"`);
          } catch (e) {
            if (e instanceof Trap) refused(c, e.message);
            else if (e instanceof Unsupported || e instanceof UnsupportedError) throw e;
            else fail(c, `${c.action!.field} threw ${(e as Error).stack}, expected a trap "${c.text}"`);
          }
          break;
        case 'assert_malformed':
        case 'assert_invalid':
          if (c.module_type === 'text') {
            r.skipped++;
            break;
          }
          try {
            load(c.filename!);
            fail(c, `${c.filename} was accepted, expected "${c.text}"`);
          } catch (e) {
            if (e instanceof CompileError) refused(c, e.message);
            else fail(c, `${c.filename} threw ${(e as Error).stack}`);
          }
          break;
        case 'assert_unlinkable':
        case 'assert_uninstantiable': {
          const compiled = load(c.filename!);
          try {
            instantiate(compiled, resolve);
            fail(c, `${c.filename} was instantiated, expected "${c.text}"`);
          } catch (e) {
            if (e instanceof UnsupportedError) throw e;
            const ok = c.type === 'assert_unlinkable' ? e instanceof LinkError : e instanceof Trap;
            if (ok) refused(c, (e as Error).message);
            else fail(c, `${c.filename} threw ${(e as Error).stack}`);
          }
          break;
        }
        default:
          throw new Unsupported(`command ${c.type}`);
      }
    } catch (e) {
      if (e instanceof Unsupported) {
        r.skipped++;
        r.notes.push(`${name}:${c.line} ${c.type}: skipped: ${e.message}`);
      } else if (e instanceof UnsupportedError) {
        r.unsupported++;
        if (c.type === 'module') r.notes.push(`${name}:${c.line} module: unsupported: ${e.message}`);
      } else fail(c, (e as Error).stack ?? String(e));
    }
  }
  return r;
}
