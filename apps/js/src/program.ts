// program.ts — a listing to a program: the function the capture marked as the program's own, and every function reachable
// from it through constant pools, each with decoded instructions and typed constants. The listing also holds node's
// internal functions that happened to be compiled during the run; they are not reachable from the root and are dropped.
//
// A constant pool entry names a function by the address of its SharedFunctionInfo, and each listing's header carries
// the same address, so the functions of a program form a tree: the root makes closures of its children with
// CreateClosure [constant index], and so on down. A function that never ran has no listing (V8 compiles lazily, when a
// function is first called): its entry stays `compiled: false`, and running it is an error that says so.
//
// What the text gives exactly, and what it does not (V8 prints constants in their short form):
//   exact      small integers (they are operands, not constants), integral numbers (`<HeapNumber 2147483648.0>`),
//              one-byte strings (`<String[3]: #log>`, `<String[3]: #a\x09b>`: see oneByteString), functions, the kind
//              of a scope
//   not exact  other numbers (printed with six significant digits: `<HeapNumber 0.333333>`), two-byte strings (their
//              escapes have no fixed length: `u#\x2713` may be one character or two), strings over 1024 characters
//              (cut short), BigInts (`<BigInt ...618>`), and the contents of array and object literals, class
//              boilerplates and scopes (`<ArrayBoilerplateDescription PACKED_SMI_ELEMENTS, …>`)
// A constant that is not exact is kept as `{ kind: 'inexact' }` with its text; the translator refuses an instruction
// that needs its value.

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { decodeAll, printInstr } from './decode.ts';
import type { Instr } from './decode.ts';
import { parseListing } from './listing.ts';
import { recoverConstants } from './source.ts';
import type { RawFunction, RawHandler } from './listing.ts';
import { verifyFunction } from './verify.ts';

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

const ADDRESS = /^(0x[0-9a-f]+) (.*)$/;
const printable = (code: number): boolean => code >= 0x20 && code <= 0x7e;

/**
 * The value of a one-byte string from the text V8 prints for it (String::PrintUC16): a printable ASCII character stands
 * for itself; `\n`, `\r` and `\\` for a newline, a carriage return and a backslash; `\xNN` for any other character, all
 * of which are below 256 in a one-byte string, so two digits always suffice. Null when the text is not what V8 prints
 * for any string, including an escape V8 does not use (`\x41` for `A`, `\x0a` for a newline): the decoding is checked
 * against the printer, not merely made to work.
 */
export function oneByteString(text: string): string | null {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c !== 0x5c) {
      if (!printable(c)) return null;
      out += text[i];
      continue;
    }
    const e = text[++i];
    if (e === 'n') out += '\n';
    else if (e === 'r') out += '\r';
    else if (e === '\\') out += '\\';
    else if (e === 'x' && /^[0-9a-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      const code = parseInt(text.slice(i + 1, i + 3), 16);
      if (printable(code) || code === 0x0a || code === 0x0d) return null;
      out += String.fromCharCode(code);
      i += 2;
    } else return null;
  }
  return out;
}

/** One constant pool entry, from V8's short form. */
export function parseConstant(text: string): Constant {
  if (/^-?\d+$/.test(text)) return { kind: 'smi', value: Number(text) };
  const m = ADDRESS.exec(text);
  const body = m ? m[2] : text;
  let k: RegExpExecArray | null;
  if ((k = /^<SharedFunctionInfo(?: (.*))?>$/.exec(body))) return { kind: 'function', address: m![1], name: k[1] ?? '' };
  if ((k = /^<ScopeInfo (\w+)>$/.exec(body))) return { kind: 'scope', scope: k[1] };
  if (body === '<ObjectBoilerplateDescription[0]>') return { kind: 'empty-object' };
  if ((k = /^<HeapNumber (-?\d+)\.0>$/.exec(body))) return { kind: 'number', value: Number(k[1]) };
  if ((k = /^<HeapNumber (.*)>$/.exec(body))) return { kind: 'inexact', what: 'a number that is not integral (V8 prints six digits)', text: body };
  if ((k = /^<String\[(\d+)\]: #(.*)>$/.exec(body))) {
    const value = oneByteString(k[2]);
    if (value !== null && value.length === Number(k[1])) return { kind: 'string', value };
    return { kind: 'inexact', what: value === null ? 'a string printed in a form not understood' : 'a string V8 prints cut short', text: body };
  }
  if (/^<String\[\d+\]: u#/.test(body)) return { kind: 'inexact', what: 'a two-byte string (its escapes have no fixed length)', text: body };
  return { kind: 'inexact', what: 'a constant V8 prints only the kind of', text: body };
}

/** A function's key before ranking (BytecodeFunction.key): its name, `#`, the first 12 hex digits of the SHA-256 of its
 * bytecode bytes. Profiles (profile.ts) and trace-repl key functions by it. */
export function functionKey(name: string, bytes: readonly number[]): string {
  return `${name}#${bytesToHex(sha256(Uint8Array.from(bytes))).slice(0, 12)}`;
}

/** One function of a listing, decoded, cross-checked with V8's text and verified (verify.ts); `id` names it. */
export function importFunction(raw: RawFunction, id: string): BytecodeFunction {
  const bytes = raw.instrs.flatMap(i => i.bytes);
  const instrs = decodeAll(bytes);
  if (instrs.length !== raw.instrs.length) throw new ImportError(`${id}: ${instrs.length} instructions decoded, ${raw.instrs.length} listed`);
  const positions = new Map<number, number>();
  instrs.forEach((ins, k) => {
    const line = raw.instrs[k];
    if (ins.offset !== line.offset) throw new ImportError(`${id}: instruction ${k} decodes at offset ${ins.offset}, the listing has ${line.offset}`);
    // the names of runtime functions, intrinsics and native context slots are only in the text
    const want = line.text.replace(/ \(0x[0-9a-f]+ @ \d+\)$/, '').replace(/ \{.*\}$/, '');
    const texts = want.includes(' ') ? want.slice(want.indexOf(' ') + 1).split(', ') : [];
    let t = 0;
    ins.types.forEach((ty, j) => {
      if (ty === 'RegCount') return;
      if (ty === 'IntrinsicId' || ty === 'RuntimeId' || ty === 'NativeContextIndex') ins.symbols[j] = texts[t]?.slice(1, -1);
      t++;
    });
    // the cross-check: what we decode from the bytes prints as V8 printed it
    const got = printInstr(ins);
    if (got !== want) throw new ImportError(`${id} @${ins.offset}: decoded as «${got}», V8 printed «${want}»`);
    if (line.pos !== null) positions.set(ins.offset, line.pos);
  });
  const f: BytecodeFunction = { id, key: functionKey(raw.name, bytes), name: raw.name, address: raw.address, parameterCount: raw.parameterCount, registerCount: raw.registerCount, instrs, positions, constants: raw.constants.map(c => parseConstant(c.text)), handlers: raw.handlers };
  // the instructions fit together: jumps, registers, constants and handlers (verify.ts)
  const problems = verifyFunction(f, raw.instrs.map(i => i.text));
  if (problems.length) throw new ImportError(`${id} ${problems[0]}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`);
  return f;
}

/**
 * The part of a capture's listing that is the program: the line that marks its root, and the listings of the root and
 * of every function reachable from it, as V8 printed them. A capture also holds the listings of node's internal
 * functions (a hundred of them, several hundred kilobytes); this is what a repository keeps beside a corpus program.
 */
export function programListing(listing: string, note = ''): string {
  const { functions: raws, marked, modes } = parseListing(listing);
  if (marked.length !== 1) throw new ImportError(`expected one function marked by %DebugPrint, found ${marked.length}`);
  if (!modes[0]) throw new ImportError('the listing does not show whether the program is strict code');
  const byAddress = new Map<string, RawFunction>();
  for (const r of raws) byAddress.set(r.address, r);
  const lines = listing.split('\n');
  const out: string[] = [...(note ? [`# ${note}`] : []), ` - shared_info: ${marked[0]} <SharedFunctionInfo>`, ` - language_mode: ${modes[0]}`];
  const seen = new Set<string>();
  const visit = (address: string): void => {
    const raw = byAddress.get(address);
    if (!raw || seen.has(address)) return;
    seen.add(address);
    out.push(...lines.slice(raw.line - 1, raw.endLine - 1));
    for (const c of raw.constants) {
      const k = parseConstant(c.text);
      if (k.kind === 'function') visit(k.address);
    }
  };
  visit(marked[0]);
  return out.join('\n') + '\n';
}

/**
 * The program of a capture's listing. With the program's source text (what the capture ran), the constants the listing
 * does not give exactly are recovered from it where they can be (source.ts); without it they stay inexact.
 */
export function importProgram(listing: string, source?: string): Program {
  const { functions: raws, marked, modes } = parseListing(listing);
  if (marked.length !== 1) throw new ImportError(`expected one function marked by %DebugPrint, found ${marked.length}`);
  if (!modes[0]) throw new ImportError('the listing does not show whether the program is strict code (capture it again)');
  // V8 prints a function again when it compiles it again (after flushing its bytecode): the last listing stands
  const byAddress = new Map<string, RawFunction>();
  for (const r of raws) byAddress.set(r.address, r);
  const rootRaw = byAddress.get(marked[0]);
  if (!rootRaw) throw new ImportError(`the marked function ${marked[0]} has no listing`);
  const functions = new Map<string, BytecodeFunction>();
  const ids = new Set<string>();
  let anonymous = 0;
  const idOf = (name: string): string => {
    let id = name || `f${anonymous++}`;
    for (let n = 2; ids.has(id); n++) id = `${name || 'f'}#${n}`;
    ids.add(id);
    return id;
  };
  /** each function's parent: the function whose constant pool names it first */
  const parents = new Map<string, string>();
  const visit = (raw: RawFunction, id: string): BytecodeFunction => {
    const f = importFunction(raw, id);
    functions.set(f.address, f);
    for (const c of f.constants) {
      if (c.kind !== 'function' || functions.has(c.address)) continue;
      const child = byAddress.get(c.address);
      if (!child) continue;
      parents.set(c.address, f.address);
      visit(child, idOf(child.name));
    }
    return f;
  };
  const root = visit(rootRaw, 'main');
  if (source !== undefined) recoverConstants(functions, root, parents, source);
  rankKeys(functions.values());
  return { strict: modes[0] === 'strict', root, functions };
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

/** `.1`, `.2`… on keys that repeat, in the order of each function's first source position (both tools have it) */
function rankKeys(fns: Iterable<BytecodeFunction>): void {
  const by = new Map<string, BytecodeFunction[]>();
  for (const f of fns) by.set(f.key, [...(by.get(f.key) ?? []), f]);
  const first = (f: BytecodeFunction): number => Math.min(...f.positions.values());
  for (const same of by.values()) {
    if (same.length < 2) continue;
    same.sort((a, b) => first(a) - first(b));
    same.forEach((f, i) => (f.key = `${f.key}.${i + 1}`));
  }
}
