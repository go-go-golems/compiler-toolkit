// test-host.ts — running a freestanding program on apps/wasm's interpreter (mid's eval), with the few host functions the
// tests' programs import from "env" (putchar and friends). Output is collected in a string. Node-free.

import { hostFunc, instantiate } from '@go-go-golems/ctk-wasm';
import type { MidProgram } from '@go-go-golems/ctk-wasm';
import type { Extern, Instance } from '@go-go-golems/ctk-wasm';
import type { FuncType, ValType } from '@go-go-golems/ctk-mid';
import { profileFuncs, profileOf } from '@go-go-golems/ctk-wasm/run/profile';
import type { Profile, ProfileLayout } from '@go-go-golems/ctk-wasm/run/profile';

export interface RunResult {
  /** main's return value (or the exit code given to exit) */
  code: number;
  out: string;
  instance: Instance;
  /** with `profile` (a program compiled with -fprofile): the counters at the end of the run */
  profile?: Profile;
}

class Exit {
  declare code: number;
  constructor(code: number) {
    this.code = code;
  }
}

const f64 = (bits: unknown) => new Float64Array(new BigUint64Array([bits as bigint]).buffer)[0];

/** instantiate a program with the test host, call main (with argc and argv if it takes them), collect what it prints */
export function run(prog: MidProgram, opts: { entry?: string; args?: unknown[]; profile?: ProfileLayout } = {}): RunResult {
  const c = { module: prog.module, ir: prog.ir, features: prog.features };
  let out = '';
  let inst: Instance | null = null;
  const mem = () => inst!.mem0().u8;
  const cstr = (p: number) => {
    const u = mem();
    let s = '';
    for (let i = p >>> 0; u[i]; i++) s += String.fromCharCode(u[i]);
    return s;
  };
  const t = (params: ValType[], results: ValType[]): FuncType => ({ params, results });
  const host: Record<string, { type: FuncType; f: (a: unknown[]) => unknown[] }> = {
    putchar: { type: t(['i32'], ['i32']), f: ([c]) => ((out += String.fromCharCode((c as number) & 0xff)), [c]) },
    puts: { type: t(['i32'], ['i32']), f: ([p]) => ((out += cstr(p as number) + '\n'), [0]) },
    print_int: { type: t(['i32'], []), f: ([v]) => ((out += String(v as number)), []) },
    print_uint: { type: t(['i32'], []), f: ([v]) => ((out += String((v as number) >>> 0)), []) },
    print_i64: { type: t(['i64'], []), f: ([v]) => ((out += String(v as bigint)), []) },
    print_u64: { type: t(['i64'], []), f: ([v]) => ((out += String(BigInt.asUintN(64, v as bigint))), []) },
    print_double: { type: t(['f64'], []), f: ([v]) => ((out += formatDouble(f64(v))), []) },
    print_str: { type: t(['i32'], []), f: ([p]) => ((out += cstr(p as number)), []) },
    // what clang calls for large copies and fills even with -fno-builtin (the differential tests run its modules too)
    memset: { type: t(['i32', 'i32', 'i32'], ['i32']), f: ([d, c, n]) => (mem().fill((c as number) & 0xff, d as number, (d as number) + (n as number)), [d]) },
    memcpy: { type: t(['i32', 'i32', 'i32'], ['i32']), f: ([d, s, n]) => (mem().copyWithin(d as number, s as number, (s as number) + (n as number)), [d]) },
    memmove: { type: t(['i32', 'i32', 'i32'], ['i32']), f: ([d, s, n]) => (mem().copyWithin(d as number, s as number, (s as number) + (n as number)), [d]) },
    exit: {
      type: t(['i32'], []),
      f: ([v]) => {
        throw new Exit(v as number);
      },
    },
    abort: {
      type: t([], []),
      f: () => {
        throw new Exit(134);
      },
    },
  };
  inst = instantiate(c, (module: string, name: string): Extern | undefined => {
    // a program compiled with -fprofile=time imports its clock (PR #24 review: the freestanding path failed to instantiate)
    const h = module === 'env' ? host[name] : module === 'ctk_profile' && opts.profile ? profileFuncs[name] : undefined;
    return h ? { kind: 'func', value: hostFunc(h.type, h.f) } : undefined;
  });
  const entry = opts.entry ?? 'main';
  const e = inst.export(entry);
  if (!e || e.kind !== 'func') throw new Error(`the module exports no function '${entry}'`);
  const nparams = e.value.type.params.length;
  const args = opts.args ?? new Array(nparams).fill(0);
  let code = 0;
  try {
    const r = inst.invoke(entry, args);
    code = r.length ? Number(r[0]) : 0;
  } catch (x) {
    if (x instanceof Exit) code = x.code;
    else throw x;
  }
  return { code, out, instance: inst, ...(opts.profile ? { profile: profileOf(opts.profile, inst.mem0().u8) } : {}) };
}

/** a double as %g would print it with 6 significant digits, enough for tests that print floats */
export function formatDouble(v: number): string {
  if (Number.isNaN(v)) return 'nan';
  if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
  if (v === 0) return Object.is(v, -0) ? '-0' : '0';
  const exp = Math.floor(Math.log10(Math.abs(v)));
  if (exp < -4 || exp >= 6) {
    const [m, e] = v.toExponential(5).split('e');
    const mm = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
    const ee = Number(e);
    return `${mm}e${ee < 0 ? '-' : '+'}${String(Math.abs(ee)).padStart(2, '0')}`;
  }
  const s = v.toFixed(Math.max(0, 5 - exp));
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}
