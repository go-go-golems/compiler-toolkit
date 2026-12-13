// The common artifact of source emission and V8 import. Keep its identity independent of either producer.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { Instr } from './decode.ts';

export interface RawHandler {
  from: number;
  to: number;
  handler: number;
  prediction: number;
  data: number;
}

export type Constant =
  | { kind: 'class-builder'; publicMethods: boolean }
  | { kind: 'template'; raw: string[]; cooked: (string | null)[] }
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'function'; address: string; name: string }
  /** Captured bindings beyond the two header slots. V8's text listing omits this count. */
  | { kind: 'scope'; scope: string; slots?: number }
  | { kind: 'smi'; value: number }
  /** the boilerplate of an object literal without properties in it (`{[k]: v}`: its properties are defined after) */
  | { kind: 'empty-object' }
  /** a literal's boilerplate, recovered from the program's source (source.ts): its properties or elements */
  | { kind: 'object-literal'; properties: [string, LiteralValue][] }
  | { kind: 'array-literal'; elements: LiteralValue[] }
  | { kind: 'inexact'; what: string; text: string };

/** one value of a boilerplate: a primitive, a hole (arrays), a nested boilerplate (copied anew each time), or a value
 * the bytecode stores right after the literal is made (V8's `uninitialized`) */
export type LiteralValue =
  | { kind: 'value'; value: number | string | boolean | null | bigint }
  | { kind: 'hole' }
  | { kind: 'computed' }
  | { kind: 'object'; properties: [string, LiteralValue][]; nullProto: boolean }
  | { kind: 'array'; elements: LiteralValue[] };

export interface BytecodeFunction {
  file?: string;
  moduleSlots?: number;
  strict?: boolean;
  /** Only source-generated functions follow the CTK suspension convention. */
  /** A synchronous generator whose only statement maps one yielded value per input. */
  mapsIterable?: boolean;
  resumeKind?: 'async' | 'generator' | 'async-generator';
  /** a name unique in the program: the function's own name, or `f<n>` for an anonymous one, `#2`… added on a clash */
  id: string;
  /**
   * the function's key shared with V8's own records (trace-repl's v8 domain, TRACE-002): its name, `#` and the first 12
   * hex digits of the SHA-256 of its bytecode as V8 printed it (`point#55160ecf8fad`); when a name and a digest repeat
   * in a program, `.1`, `.2`… in the order of each function's first source position. Addresses and `id` differ between
   * runs and tools; the bytecode does not, so trace-repl computes the same key from the same listing.
   */
  key: string;
  name: string;
  address: string;
  /** the number of parameters, the receiver included (V8's "Parameter count") */
  parameterCount: number;
  registerCount: number;
  instrs: Instr[];
  /** source positions by instruction offset */
  positions: Map<number, number>;
  constants: Constant[];
  handlers: RawHandler[];
}

export interface Program {
  /** whether the program is strict code (a sloppy program's functions see the global object as `this` when called
   * without a receiver, and ignore failed assignments) */
  strict: boolean;
  root: BytecodeFunction;
  /** every compiled function of the program, the root first, by SharedFunctionInfo address */
  functions: Map<string, BytecodeFunction>;
  /** the functions our front end left out (CTK-JS-019 design-doc/01, D6), by address: why */
  refused?: Map<string, string>;
}

export class ImportError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'ImportError';
  }
}

/** A function's key before ranking (BytecodeFunction.key): its name, `#`, the first 12 hex digits of the SHA-256 of its
 * bytecode bytes. Profiles (profile.ts) and trace-repl key functions by it. */
export function functionKey(name: string, bytes: readonly number[]): string {
  return `${name}#${bytesToHex(sha256(Uint8Array.from(bytes))).slice(0, 12)}`;
}

/** A function's `name` from the name its listing shows. V8's listing prints a function's debug name, which for an
 * anonymous function is the name its parser inferred from the context (`obj.method`, `console.log.f`: identifiers
 * joined by dots); such a function's `name` is empty (CTK-JS-004 design-doc/01 §13.10). A function never compiled
 * shows as `<name> (never compiled)`, one our front end refused as `<name> (not compiled: <why>)`, an anonymous one as
 * `anonymous`. */
export function functionNameOf(listed: string): string {
  const name = listed.replace(/ \((never compiled|not compiled: .*)\)$/, '').replace(/^anonymous$/, '');
  return /^[\w$<>]+(\.[\w$<>]+)+$/.test(name) ? '' : name;
}

/** `.1`, `.2`… on keys that repeat, in source order. Listings recover this order from positions */
export function rankKeys(fns: Iterable<BytecodeFunction>, order?: (fn: BytecodeFunction) => number): void {
  const by = new Map<string, BytecodeFunction[]>();
  for (const f of fns) by.set(f.key, [...(by.get(f.key) ?? []), f]);
  for (const same of by.values()) {
    if (same.length < 2) continue;
    if (order) same.sort((a, b) => order(a) - order(b));
    same.forEach((f, i) => (f.key = `${f.key}.${i + 1}`));
  }
}
