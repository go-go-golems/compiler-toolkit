// spec/rv32emu.ts — the spec scripts on RV32 code: every module of a script compiled to an RV32 code image
// (rv32/compile.ts), instantiated by the emulator runtime (ctk-backend/rv32's EmuRuntime) on packages/rv32's emulator,
// one machine per script. Values are compared bit for bit, as the native engine does, except v128 results: those lane
// by lane, with the NaN classes of the expectation (`v128Matches`, as the interpreter's runner does). A v128 crosses the
// host boundary as one 128-bit integer, byte 0 the lowest (the emulator runtime splits it into the four words of the
// RV32 ABI). Malformed and invalid modules are refused by the front end, as everywhere.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileRv32Image } from '../rv32/compile.ts';
import { EmuRuntime, LinkError32, Trap32 } from '@go-go-golems/ctk-backend/rv32';
import type { Extern32, Instance32 } from '@go-go-golems/ctk-backend/rv32';
import { CompileError, UnsupportedError, v128 } from '@go-go-golems/ctk-mid';
import type { V128 } from '@go-go-golems/ctk-mid';
import { FEATURES, messageMatches, parseValue, specDir, v128Matches } from './runner.ts';
import type { SpecSuite } from './runner.ts';
import type { Command, JsonValue, ScriptResult } from './runner.ts';
import { readModule } from './modules.ts';

export interface Rv32EmuOptions {
  suite: SpecSuite;
  verbose?: boolean;
  /** the IR optimizations of compileRv32Image (default true; `--no-opt`) */
  opt?: boolean;
  /** the directory of the script and its modules (default: the suite's, specDir) */
  dir?: string;
  /** run every valid module after Wasm → mid → Wasm (spec/modules.ts) */
  roundtrip?: boolean;
}

export class Unsupported extends Error {}
const UNSUPPORTED = Symbol('unsupported');

/** a v128's 16 bytes as one unsigned integer, byte 0 the lowest (the runtime's bits of a v128) */
export const v128Bits = (v: V128): bigint => v.reduceRight((acc, x) => (acc << 8n) | BigInt(x), 0n);
/** the v128 of the runtime's bits */
export const bitsV128 = (bits: bigint): V128 => v128(Array.from({ length: 16 }, (_, i) => Number((bits >> BigInt(8 * i)) & 0xffn)));

/** a spec value as the bits the runtime takes (externref: the host value + 1, 0 is null) */
export function argBits(v: JsonValue): bigint {
  const s = v.value as string;
  switch (v.type) {
    case 'v128':
      return v128Bits(parseValue(v) as V128);
    case 'i32':
    case 'f32':
      return BigInt(Number(s) >>> 0);
    case 'i64':
    case 'f64':
      return BigInt.asUintN(64, BigInt(s));
    case 'externref':
      return s === 'null' ? 0n : BigInt(s) + 1n;
    case 'funcref':
      if (s === 'null') return 0n;
  }
  throw new Unsupported(`values of type ${v.type}`);
}

export function resultMatches(bits: bigint, e: JsonValue): boolean {
  const s = e.value as string;
  const lo = Number(bits & 0xffffffffn);
  switch (e.type) {
    case 'v128':
      // lane by lane, with the NaN classes per float lane, as the interpreter's runner compares
      return v128Matches(bitsV128(bits), e);
    case 'i32':
      return lo === Number(s) >>> 0;
    case 'i64':
      return bits === BigInt.asUintN(64, BigInt(s));
    case 'f32':
      if (s === 'nan:canonical') return (lo & 0x7fffffff) === 0x7fc00000;
      if (s === 'nan:arithmetic') return (lo & 0x7f800000) === 0x7f800000 && (lo & 0x00400000) !== 0;
      return lo === Number(s) >>> 0;
    case 'f64':
      if (s === 'nan:canonical') return (bits & 0x7fffffffffffffffn) === 0x7ff8000000000000n;
      if (s === 'nan:arithmetic') return (bits & 0x7ff0000000000000n) === 0x7ff0000000000000n && (bits & 0x0008000000000000n) !== 0n;
      return bits === BigInt(s);
    case 'externref':
      return s === 'null' ? bits === 0n : bits === BigInt(s) + 1n;
    case 'funcref':
      return s === 'null' ? bits === 0n : bits !== 0n;
  }
  throw new Unsupported(`values of type ${e.type}`);
}

/** Run one script on the emulator; never throws for a failing assertion. */
export function runScriptRv32Emu(name: string, opts: Rv32EmuOptions): ScriptResult {
  const dir = opts.dir ?? specDir(opts.suite);
  const features = FEATURES[opts.suite];
  const script = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as { commands: Command[] };
  const r: ScriptResult = { name, passed: 0, failed: 0, skipped: 0, unsupported: 0, mismatches: 0, failures: [], notes: [] };
  const rt = new EmuRuntime();
  // a module the backend refuses (UnsupportedError) leaves this marker as its instance: commands on it are unsupported
  const registered = new Map<string, Map<string, Extern32> | typeof UNSUPPORTED>([['spectest', rt.spectest()]]);
  const named = new Map<string, Instance32 | typeof UNSUPPORTED>();
  let current: Instance32 | typeof UNSUPPORTED | null = null;
  const resolve = (module: string, field: string) => {
    const m = registered.get(module);
    if (m === UNSUPPORTED) throw new UnsupportedError(`imports from ${module}, a module the engine does not support`);
    return m?.get(field);
  };
  const images = new Map<string, Uint8Array>();
  const load = (file: string): Uint8Array => {
    let img = images.get(file);
    if (!img) images.set(file, (img = compileRv32Image(readModule(dir, file, features, opts.roundtrip), { features, opt: opts.opt }).image));
    return img;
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
  const act = (c: Command): bigint[] => {
    const a = c.action!;
    const inst = a.module ? named.get(a.module) : current;
    if (inst === UNSUPPORTED) throw new UnsupportedError('a module the engine does not support');
    if (!inst) throw new Error(`no module ${a.module ?? '(current)'}`);
    const ex = inst.exports.get(a.field);
    if (a.type === 'get') {
      if (!ex || ex.kind !== 'global') throw new Error(`no exported global ${a.field}`);
      return [rt.readGlobal(ex.value)];
    }
    if (!ex || ex.kind !== 'func') throw new Error(`no exported function ${a.field}`);
    return rt.call(ex.value, (a.args ?? []).map(argBits));
  };
  const call = (c: Command) => `${c.action!.field}(${(c.action!.args ?? []).map(a => a.value).join(', ')})`;
  const hex = (v: bigint) => v.toString(16);

  for (const c of script.commands) {
    try {
      switch (c.type) {
        case 'module': {
          current = null;
          try {
            current = rt.instantiate(load(c.filename!), resolve);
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
          act(c);
          r.passed++;
          break;
        case 'assert_return': {
          const exp = c.expected ?? [];
          for (const e of exp) if (!['i32', 'i64', 'f32', 'f64', 'v128', 'externref', 'funcref'].includes(e.type)) throw new Unsupported(`values of type ${e.type}`);
          let got: bigint[];
          try {
            got = act(c);
          } catch (e) {
            if (e instanceof Trap32) {
              fail(c, `${call(c)} trapped "${e.message}", expected [${exp.map(e => `${e.type}:${e.value}`).join(', ')}]`);
              break;
            }
            throw e;
          }
          if (got.length === exp.length && exp.every((e, i) => resultMatches(got[i], e))) r.passed++;
          else fail(c, `${call(c)} = [${got.map(hex).join(', ')}], expected [${exp.map(e => `${e.type}:${e.value}`).join(', ')}]`);
          break;
        }
        case 'assert_trap':
        case 'assert_exhaustion':
          try {
            const got = act(c);
            fail(c, `${call(c)} returned [${got.map(hex).join(', ')}], expected a trap "${c.text}"`);
          } catch (e) {
            if (e instanceof Trap32) refused(c, e.message);
            else if (e instanceof Unsupported || e instanceof UnsupportedError) throw e;
            else fail(c, `${call(c)} threw ${(e as Error).message}, expected a trap "${c.text}"`);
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
          const img = load(c.filename!);
          try {
            rt.instantiate(img, resolve);
            fail(c, `${c.filename} was instantiated, expected "${c.text}"`);
          } catch (e) {
            if (e instanceof UnsupportedError) throw e;
            const ok = c.type === 'assert_unlinkable' ? e instanceof LinkError32 : e instanceof Trap32;
            if (ok) refused(c, (e as Error).message);
            else fail(c, `${c.filename} threw ${(e as Error).message}`);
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
