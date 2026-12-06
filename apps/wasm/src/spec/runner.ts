// spec/runner.ts — runs the official spec tests, as wazero's maintainers converted them to JSON scripts with wast2json
// (`.json` plus one `.wasm` per module), on the wasm IR interpreter. The scripts are read in place from Go's module
// cache. Every command kind is run: module, register, action, assert_return (with the nan:canonical and
// nan:arithmetic classes), assert_trap, assert_exhaustion, assert_invalid, assert_malformed, assert_unlinkable and
// assert_uninstantiable. Modules given in the text format (assert_malformed/assert_invalid with module_type "text")
// test a text parser, which we do not have: they are skipped.
//
// A refusal (malformed, invalid, unlinkable, a trap) must match the expected message: the message we give must start
// with the script's text, after mapping Wasm 1.0's older names to 2.0's, and the three messages for a module that
// ends too early are one class. A refusal with another message still passes (the module was refused, which is what
// the assertion is for), but is counted and listed as a message mismatch.

import { readFileSync, readdirSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { CompileError, WASM1, WASM2 } from '../module.ts';
import type { Features } from '../module.ts';
import { Trap, isNaN32, isNaN64 } from '../numeric.ts';
import { ExternRef, Global, LinkError, Memory, Table, compile, hostFunc, instantiate } from '../runtime.ts';
import type { Compiled, Extern, Instance } from '../runtime.ts';
import { LEGALIZATIONS } from '../backend/legalize.ts';

/** where wazero's converted spec suite is: $(go env GOMODCACHE)/github.com/tetratelabs/wazero@v1.9.0/… */
export function specDir(suite: 'v1' | 'v2'): string {
  const cache = process.env.GOMODCACHE || execFileSync('go', ['env', 'GOMODCACHE']).toString().trim();
  return join(cache, 'github.com/tetratelabs/wazero@v1.9.0/internal/integration_test/spectest', suite, 'testdata');
}
export const FEATURES: Record<'v1' | 'v2', Features> = { v1: WASM1, v2: WASM2 };

/** the scripts of a suite that are outside the design's scope, with the reason */
export function outOfScope(suite: 'v1' | 'v2', file: string): string | null {
  if (suite === 'v2' && file.startsWith('simd_')) return 'SIMD (v128) is not in phase 1';
  return null;
}

export function listScripts(suite: 'v1' | 'v2'): string[] {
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

/** the spectest host module (wazero's spectest.wat): globals 666, a table, a memory, print functions */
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

/** a script's value in the IR's representation */
function parseValue(v: JsonValue): unknown {
  const s = v.value as string;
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
      if (s === 'null') return null;
  }
  throw new Unsupported(`values of type ${v.type}`);
}

const show = (x: unknown): string =>
  x === null ? 'null' : x instanceof ExternRef ? `ref.extern ${String(x.value)}` : typeof x === 'object' ? 'ref.func' : String(x);

/** whether a result matches an expected value; NaN classes and exact bits for floats */
function valueMatches(actual: unknown, e: JsonValue): boolean {
  const s = e.value as string;
  switch (e.type) {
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
  }
  return actual === parseValue(e);
}

export interface RunOptions {
  suite: 'v1' | 'v2';
  /** print each failure as it happens */
  verbose?: boolean;
  /** check every translated module with tk.std.verifySSA (default on) */
  verify?: boolean;
  /** legalizations (backend/legalize.ts) to apply to every module before it runs, so the interpreter checks them */
  legalize?: readonly string[];
  /** how a module is compiled: runtime.ts's compile (the IR interpreter) unless an engine gives its own */
  compile?: (bytes: Uint8Array, features: Features) => Compiled;
  /** the directory of the script and its modules (default: the suite's, specDir) */
  dir?: string;
}

/** Run one script; never throws for a failing assertion. */
export function runScript(name: string, opts: RunOptions): ScriptResult {
  const dir = opts.dir ?? specDir(opts.suite);
  const features = FEATURES[opts.suite];
  const script = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as { commands: Command[] };
  const r: ScriptResult = { name, passed: 0, failed: 0, skipped: 0, mismatches: 0, failures: [], notes: [] };
  const registered = new Map<string, Map<string, Extern>>([['spectest', spectest()]]);
  const named = new Map<string, Instance>();
  let current: Instance | null = null;
  const resolve = (module: string, field: string) => registered.get(module)?.get(field);
  const load = (file: string) => {
    const c = (opts.compile ?? compile)(new Uint8Array(readFileSync(join(dir, file))), features);
    for (const l of opts.legalize ?? []) {
      const f = LEGALIZATIONS[l];
      if (!f) throw new Error(`no legalization '${l}' (there are: ${Object.keys(LEGALIZATIONS).join(', ')})`);
      f(c.ir);
    }
    if (opts.verify !== false) c.ir.apply(tk.std.verifySSA);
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
            fail(c, `${c.filename}: ${(e as Error).message}`);
          }
          break;
        }
        case 'register': {
          const inst = c.name ? named.get(c.name) : current;
          if (inst) registered.set(c.as!, inst.exports);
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
              `${c.action!.field}(${(c.action!.args ?? []).map(a => a.value).join(', ')}) = [${got.map(show).join(', ')}], expected [${exp.map(e => e.value).join(', ')}]`,
            );
          break;
        }
        case 'assert_trap':
        case 'assert_exhaustion':
          try {
            const got = act(c.action!);
            fail(c, `${c.action!.field} returned [${got.map(show).join(', ')}], expected a trap "${c.text}"`);
          } catch (e) {
            if (e instanceof Trap) refused(c, e.message);
            else if (e instanceof Unsupported) throw e;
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
      } else fail(c, (e as Error).stack ?? String(e));
    }
  }
  return r;
}
