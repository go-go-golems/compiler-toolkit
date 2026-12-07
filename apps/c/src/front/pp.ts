// pp.ts — the preprocessor (C11 6.10): directives, conditional inclusion, file inclusion and macro expansion.
//
// Macro expansion is Prosser's algorithm, the one the C standard's description is written from: every token carries
// a hide set, the names of the macros whose expansion produced it. A macro name whose own name is in its hide set is
// not expanded (and is "painted": it never expands again). An object-like macro's replacement gets the hide set of the
// name plus the name; a function-like macro's gets the intersection of the hide sets of the name and of the closing
// parenthesis, plus the name. Arguments are fully expanded on their own before substitution, except where they are
// operands of `#` or `##`; the substituted list is then rescanned together with the rest of the input. Empty arguments
// next to `##` are placemarkers (6.10.3.3), and GNU's `, ## __VA_ARGS__` drops the comma when there are no variadic
// arguments.
//
// Files reach the preprocessor through a resolver the host passes in, so this module uses no node APIs.

import { CError, fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import { lex, relexOne, spell } from './lex.ts';
import type { Token } from './lex.ts';

/** finds an included file: `angled` for `#include <…>`; `from` is the including file's path */
/**
 * a header by name, from the including file `from`: "x.h" (angled false) or <x.h>; with `next` (#include_next), the
 * search starts after the directory `from` was found in
 */
export type IncludeResolver = (name: string, angled: boolean, from: string, next?: boolean) => { path: string; text: string } | null;

export interface PPOptions {
  resolve?: IncludeResolver;
  /** -D: name to replacement text ('' for an empty definition) */
  defines?: Record<string, string>;
  undefs?: string[];
}

interface Macro {
  name: string;
  fn: boolean;
  params: string[];
  variadic: boolean;
  body: Token[];
  builtin?: (t: Token) => Token[];
}

interface Cond {
  /** the current group is being compiled */
  active: boolean;
  /** some group of this #if has been taken */
  taken: boolean;
  /** the enclosing context is active */
  outer: boolean;
  sawElse: boolean;
  pos: Pos;
}

interface FileLayer {
  toks: Token[];
  i: number;
  path: string;
  /** #line: the presumed name and the difference between presumed and physical line numbers */
  name: string;
  delta: number;
  conds: Cond[];
}

const tokAt = (t: Token): Pos => ({ file: t.file, line: t.line, col: t.col });

/** the predefined macros: clang's wasm32 values (clang --target=wasm32 -dM -E), freestanding */
export const PREDEFINED: Record<string, string> = {
  __STDC__: '1',
  __STDC_VERSION__: '201112L',
  __STDC_HOSTED__: '0',
  __STDC_UTF_16__: '1',
  __STDC_UTF_32__: '1',
  __STDC_NO_ATOMICS__: '1',
  __STDC_NO_THREADS__: '1',
  __ctk_c__: '1',
  __wasm: '1',
  __wasm__: '1',
  __wasm32: '1',
  __wasm32__: '1',
  __wasm_sign_ext__: '1',
  __wasm_bulk_memory__: '1',
  __wasm_nontrapping_fptoint__: '1',
  __ILP32__: '1',
  _ILP32: '1',
  __ORDER_LITTLE_ENDIAN__: '1234',
  __ORDER_BIG_ENDIAN__: '4321',
  __BYTE_ORDER__: '__ORDER_LITTLE_ENDIAN__',
  __LITTLE_ENDIAN__: '1',
  __CHAR_BIT__: '8',
  __BIGGEST_ALIGNMENT__: '16',
  __POINTER_WIDTH__: '32',
  __SIZEOF_SHORT__: '2',
  __SIZEOF_INT__: '4',
  __SIZEOF_LONG__: '4',
  __SIZEOF_LONG_LONG__: '8',
  __SIZEOF_POINTER__: '4',
  __SIZEOF_FLOAT__: '4',
  __SIZEOF_DOUBLE__: '8',
  __SIZEOF_LONG_DOUBLE__: '8',
  __SIZEOF_SIZE_T__: '4',
  __SIZEOF_PTRDIFF_T__: '4',
  __SIZEOF_WCHAR_T__: '4',
  __SIZEOF_WINT_T__: '4',
  __SCHAR_MAX__: '127',
  __SHRT_MAX__: '32767',
  __INT_MAX__: '2147483647',
  __LONG_MAX__: '2147483647L',
  __LONG_LONG_MAX__: '9223372036854775807LL',
  __WCHAR_MAX__: '2147483647',
  __WINT_MAX__: '2147483647',
  __INTMAX_MAX__: '9223372036854775807LL',
  __UINTMAX_MAX__: '18446744073709551615ULL',
  __SIZE_MAX__: '4294967295UL',
  __PTRDIFF_MAX__: '2147483647L',
  __INTPTR_MAX__: '2147483647L',
  __UINTPTR_MAX__: '4294967295UL',
  __INT8_MAX__: '127',
  __INT16_MAX__: '32767',
  __INT32_MAX__: '2147483647',
  __INT64_MAX__: '9223372036854775807LL',
  __UINT8_MAX__: '255',
  __UINT16_MAX__: '65535',
  __UINT32_MAX__: '4294967295U',
  __UINT64_MAX__: '18446744073709551615ULL',
  __SIZE_TYPE__: 'long unsigned int',
  __PTRDIFF_TYPE__: 'long int',
  __INTPTR_TYPE__: 'long int',
  __UINTPTR_TYPE__: 'long unsigned int',
  __INTMAX_TYPE__: 'long long int',
  __UINTMAX_TYPE__: 'long long unsigned int',
  __WCHAR_TYPE__: 'int',
  __WINT_TYPE__: 'int',
  __CHAR16_TYPE__: 'unsigned short',
  __CHAR32_TYPE__: 'unsigned int',
  __INT8_TYPE__: 'signed char',
  __INT16_TYPE__: 'short',
  __INT32_TYPE__: 'int',
  __INT64_TYPE__: 'long long int',
  __UINT8_TYPE__: 'unsigned char',
  __UINT16_TYPE__: 'unsigned short',
  __UINT32_TYPE__: 'unsigned int',
  __UINT64_TYPE__: 'long long unsigned int',
  __INT_LEAST8_TYPE__: 'signed char',
  __INT_LEAST16_TYPE__: 'short',
  __INT_LEAST32_TYPE__: 'int',
  __INT_LEAST64_TYPE__: 'long long int',
  __UINT_LEAST8_TYPE__: 'unsigned char',
  __UINT_LEAST16_TYPE__: 'unsigned short',
  __UINT_LEAST32_TYPE__: 'unsigned int',
  __UINT_LEAST64_TYPE__: 'long long unsigned int',
  __INT_FAST8_TYPE__: 'signed char',
  __INT_FAST16_TYPE__: 'short',
  __INT_FAST32_TYPE__: 'int',
  __INT_FAST64_TYPE__: 'long long int',
  __UINT_FAST8_TYPE__: 'unsigned char',
  __UINT_FAST16_TYPE__: 'unsigned short',
  __UINT_FAST32_TYPE__: 'unsigned int',
  __UINT_FAST64_TYPE__: 'long long unsigned int',
  __INT8_C_SUFFIX__: '',
  __INT16_C_SUFFIX__: '',
  __INT32_C_SUFFIX__: '',
  __INT64_C_SUFFIX__: 'LL',
  __UINT8_C_SUFFIX__: '',
  __UINT16_C_SUFFIX__: '',
  __UINT32_C_SUFFIX__: 'U',
  __UINT64_C_SUFFIX__: 'ULL',
  __INTMAX_C_SUFFIX__: 'LL',
  __UINTMAX_C_SUFFIX__: 'ULL',
  __FLT_RADIX__: '2',
  __FLT_MANT_DIG__: '24',
  __FLT_DIG__: '6',
  __FLT_DECIMAL_DIG__: '9',
  __FLT_MIN_EXP__: '(-125)',
  __FLT_MIN_10_EXP__: '(-37)',
  __FLT_MAX_EXP__: '128',
  __FLT_MAX_10_EXP__: '38',
  __FLT_MAX__: '3.40282347e+38F',
  __FLT_MIN__: '1.17549435e-38F',
  __FLT_EPSILON__: '1.19209290e-7F',
  __FLT_DENORM_MIN__: '1.40129846e-45F',
  __DBL_MANT_DIG__: '53',
  __DBL_DIG__: '15',
  __DBL_DECIMAL_DIG__: '17',
  __DBL_MIN_EXP__: '(-1021)',
  __DBL_MIN_10_EXP__: '(-307)',
  __DBL_MAX_EXP__: '1024',
  __DBL_MAX_10_EXP__: '308',
  __DBL_MAX__: '1.7976931348623157e+308',
  __DBL_MIN__: '2.2250738585072014e-308',
  __DBL_EPSILON__: '2.2204460492503131e-16',
  __DBL_DENORM_MIN__: '4.9406564584124654e-324',
  // long double is double (a documented deviation from clang's wasm32, where it is binary128)
  __LDBL_MANT_DIG__: '53',
  __LDBL_DIG__: '15',
  __LDBL_DECIMAL_DIG__: '17',
  __LDBL_MIN_EXP__: '(-1021)',
  __LDBL_MIN_10_EXP__: '(-307)',
  __LDBL_MAX_EXP__: '1024',
  __LDBL_MAX_10_EXP__: '308',
  __LDBL_MAX__: '1.7976931348623157e+308L',
  __LDBL_MIN__: '2.2250738585072014e-308L',
  __LDBL_EPSILON__: '2.2204460492503131e-16L',
  __LDBL_DENORM_MIN__: '4.9406564584124654e-324L',
  __DECIMAL_DIG__: '17',
  __USER_LABEL_PREFIX__: '',
  __NO_MATH_ERRNO__: '1',
  // clang's for wasm32, which wasi-libc's headers use (its inttypes.h: PRId64 is __INT64_FMTd__): the printf formats
  // and widths of the integer types, the float types' properties, the memory orders
  __ATOMIC_ACQUIRE: '2',
  __ATOMIC_ACQ_REL: '4',
  __ATOMIC_CONSUME: '1',
  __ATOMIC_RELAXED: '0',
  __ATOMIC_RELEASE: '3',
  __ATOMIC_SEQ_CST: '5',
  __DBL_HAS_DENORM__: '1',
  __DBL_HAS_INFINITY__: '1',
  __DBL_HAS_QUIET_NAN__: '1',
  __FINITE_MATH_ONLY__: '0',
  __FLT_HAS_DENORM__: '1',
  __FLT_HAS_INFINITY__: '1',
  __FLT_HAS_QUIET_NAN__: '1',
  __INT16_FMTd__: '"hd"',
  __INT16_FMTi__: '"hi"',
  __INT32_FMTd__: '"d"',
  __INT32_FMTi__: '"i"',
  __INT64_FMTd__: '"lld"',
  __INT64_FMTi__: '"lli"',
  __INT8_FMTd__: '"hhd"',
  __INT8_FMTi__: '"hhi"',
  __INTMAX_FMTd__: '"lld"',
  __INTMAX_FMTi__: '"lli"',
  __INTMAX_WIDTH__: '64',
  __INTPTR_FMTd__: '"ld"',
  __INTPTR_FMTi__: '"li"',
  __INTPTR_WIDTH__: '32',
  __INT_FAST16_FMTd__: '"hd"',
  __INT_FAST16_FMTi__: '"hi"',
  __INT_FAST32_FMTd__: '"d"',
  __INT_FAST32_FMTi__: '"i"',
  __INT_FAST64_FMTd__: '"lld"',
  __INT_FAST64_FMTi__: '"lli"',
  __INT_FAST8_FMTd__: '"hhd"',
  __INT_FAST8_FMTi__: '"hhi"',
  __INT_LEAST16_FMTd__: '"hd"',
  __INT_LEAST16_FMTi__: '"hi"',
  __INT_LEAST32_FMTd__: '"d"',
  __INT_LEAST32_FMTi__: '"i"',
  __INT_LEAST64_FMTd__: '"lld"',
  __INT_LEAST64_FMTi__: '"lli"',
  __INT_LEAST8_FMTd__: '"hhd"',
  __INT_LEAST8_FMTi__: '"hhi"',
  __LDBL_HAS_DENORM__: '1',
  __LDBL_HAS_INFINITY__: '1',
  __LDBL_HAS_QUIET_NAN__: '1',
  __ORDER_PDP_ENDIAN__: '3412',
  __PTRDIFF_FMTd__: '"ld"',
  __PTRDIFF_FMTi__: '"li"',
  __PTRDIFF_WIDTH__: '32',
  __SIZE_FMTX__: '"lX"',
  __SIZE_FMTo__: '"lo"',
  __SIZE_FMTu__: '"lu"',
  __SIZE_FMTx__: '"lx"',
  __SIZE_WIDTH__: '32',
  __UINT16_FMTX__: '"hX"',
  __UINT16_FMTo__: '"ho"',
  __UINT16_FMTu__: '"hu"',
  __UINT16_FMTx__: '"hx"',
  __UINT32_FMTX__: '"X"',
  __UINT32_FMTo__: '"o"',
  __UINT32_FMTu__: '"u"',
  __UINT32_FMTx__: '"x"',
  __UINT64_FMTX__: '"llX"',
  __UINT64_FMTo__: '"llo"',
  __UINT64_FMTu__: '"llu"',
  __UINT64_FMTx__: '"llx"',
  __UINT8_FMTX__: '"hhX"',
  __UINT8_FMTo__: '"hho"',
  __UINT8_FMTu__: '"hhu"',
  __UINT8_FMTx__: '"hhx"',
  __UINTMAX_FMTX__: '"llX"',
  __UINTMAX_FMTo__: '"llo"',
  __UINTMAX_FMTu__: '"llu"',
  __UINTMAX_FMTx__: '"llx"',
  __UINTMAX_WIDTH__: '64',
  __UINTPTR_FMTX__: '"lX"',
  __UINTPTR_FMTo__: '"lo"',
  __UINTPTR_FMTu__: '"lu"',
  __UINTPTR_FMTx__: '"lx"',
  __UINTPTR_WIDTH__: '32',
  __UINT_FAST16_FMTX__: '"hX"',
  __UINT_FAST16_FMTo__: '"ho"',
  __UINT_FAST16_FMTu__: '"hu"',
  __UINT_FAST16_FMTx__: '"hx"',
  __UINT_FAST32_FMTX__: '"X"',
  __UINT_FAST32_FMTo__: '"o"',
  __UINT_FAST32_FMTu__: '"u"',
  __UINT_FAST32_FMTx__: '"x"',
  __UINT_FAST64_FMTX__: '"llX"',
  __UINT_FAST64_FMTo__: '"llo"',
  __UINT_FAST64_FMTu__: '"llu"',
  __UINT_FAST64_FMTx__: '"llx"',
  __UINT_FAST8_FMTX__: '"hhX"',
  __UINT_FAST8_FMTo__: '"hho"',
  __UINT_FAST8_FMTu__: '"hhu"',
  __UINT_FAST8_FMTx__: '"hhx"',
  __UINT_LEAST16_FMTX__: '"hX"',
  __UINT_LEAST16_FMTo__: '"ho"',
  __UINT_LEAST16_FMTu__: '"hu"',
  __UINT_LEAST16_FMTx__: '"hx"',
  __UINT_LEAST32_FMTX__: '"X"',
  __UINT_LEAST32_FMTo__: '"o"',
  __UINT_LEAST32_FMTu__: '"u"',
  __UINT_LEAST32_FMTx__: '"x"',
  __UINT_LEAST64_FMTX__: '"llX"',
  __UINT_LEAST64_FMTo__: '"llo"',
  __UINT_LEAST64_FMTu__: '"llu"',
  __UINT_LEAST64_FMTx__: '"llx"',
  __UINT_LEAST8_FMTX__: '"hhX"',
  __UINT_LEAST8_FMTo__: '"hho"',
  __UINT_LEAST8_FMTu__: '"hhu"',
  __UINT_LEAST8_FMTx__: '"hhx"',
  __WCHAR_WIDTH__: '32',
  __WINT_WIDTH__: '32',
};

/** the result of preprocessing: the token list (ending with eof) and the files that were read */
export interface PPResult {
  tokens: Token[];
  /** the text of every file read, by path */
  files: Map<string, string>;
}

export function preprocess(text: string, path: string, opts: PPOptions = {}): PPResult {
  const pp = new Preprocessor(opts);
  pp.pushFile(text, path);
  const out: Token[] = [];
  for (;;) {
    const t = pp.next();
    if (t.kind === 'other' && (t.text === "'" || t.text === '"')) fail(tokAt(t), `missing terminating ${t.text} character`);
    out.push(pp.pack === undefined ? t : { ...t, pack: pp.pack });
    if (t.kind === 'eof') break;
  }
  return { tokens: out, files: pp.seen };
}

/** -E: the preprocessed text, one source line per output line where possible */
export function preprocessedText(toks: readonly Token[]): string {
  let s = '';
  let line = -1,
    file = '';
  for (const t of toks) {
    if (t.kind === 'eof') break;
    if (t.file !== file || t.line !== line) {
      if (s) s += '\n';
      if (t.file !== file) s += `# ${t.line} "${t.file}"\n`;
      file = t.file;
      line = t.line;
    } else if (t.space) s += ' ';
    s += t.text;
  }
  return s + '\n';
}

const union = (a: Set<string> | null, name: string): Set<string> => {
  const s = new Set(a ?? []);
  s.add(name);
  return s;
};
const intersect = (a: Set<string> | null, b: Set<string> | null): Set<string> | null => {
  if (!a || !b) return null;
  const s = new Set<string>();
  for (const x of a) if (b.has(x)) s.add(x);
  return s;
};

class Preprocessor {
  declare macros: Map<string, Macro>;
  /** the definitions saved by #pragma push_macro, by name (undefined: the name was not defined) */
  declare pushed: Map<string, (Macro | undefined)[]>;
  declare files: FileLayer[];
  /** tokens to read before the files: the reversed front of the input (macro expansions, peeked tokens) */
  declare pending: Token[];
  declare once: Set<string>;
  declare seen: Map<string, string>;
  /** the file layers put aside while a list is expanded in isolation */
  declare outer: FileLayer[];
  declare resolve: IncludeResolver;
  declare counter: number;
  declare depth: number;
  /** #pragma pack: the maximum member alignment now (undefined: none), and the values saved by pack(push) */
  declare pack: number | undefined;
  declare packStack: (number | undefined)[];
  constructor(opts: PPOptions) {
    this.macros = new Map();
    this.pushed = new Map();
    this.pack = undefined;
    this.packStack = [];
    this.files = [];
    this.pending = [];
    this.once = new Set();
    this.seen = new Map();
    this.outer = [];
    this.resolve = opts.resolve ?? (() => null);
    this.counter = 0;
    this.depth = 0;
    for (const [k, v] of Object.entries(PREDEFINED)) this.defineText(k, v);
    for (const [k, v] of Object.entries(opts.defines ?? {})) this.defineText(k, v);
    for (const k of opts.undefs ?? []) this.macros.delete(k);
    const builtin = (name: string, f: (t: Token) => Token[]) =>
      this.macros.set(name, { name, fn: false, params: [], variadic: false, body: [], builtin: f });
    const mk = (t: Token, kind: Token['kind'], text: string): Token => ({ ...t, kind, text, hide: null, noexpand: false });
    builtin('__FILE__', t => [mk(t, 'str', JSON.stringify(this.presumed(t).file))]);
    builtin('__LINE__', t => [mk(t, 'num', String(this.presumed(t).line))]);
    builtin('__COUNTER__', t => [mk(t, 'num', String(this.counter++))]);
    // fixed, so that the output does not depend on when it was compiled
    builtin('__DATE__', t => [mk(t, 'str', '"Jan  1 2026"')]);
    builtin('__TIME__', t => [mk(t, 'str', '"00:00:00"')]);
  }

  /** the presumed position of a token (after #line) */
  presumed(t: Token): { file: string; line: number } {
    // while a list is expanded in isolation (#if, macro arguments) the file layers are put aside: use those
    const files = this.files.length ? this.files : this.outer;
    const f = files[files.length - 1];
    if (f && f.path === t.file) return { file: f.name, line: t.line + f.delta };
    return { file: t.file, line: t.line };
  }

  defineText(name: string, text: string): void {
    // -D'f(a)=body' defines a function-like macro, as gcc and clang do: the text is a #define line
    if (name.includes('(')) {
      const l = lex(`${name} ${text}`, '<command line>').slice(0, -1);
      return this.define(l, tokAt(l[0]));
    }
    const body = lex(text, '<built-in>').slice(0, -1);
    if (body.length) body[0].space = false;
    this.macros.set(name, { name, fn: false, params: [], variadic: false, body });
  }

  pushFile(text: string, path: string): void {
    if (this.files.length > 200) fail(null, `#include nested too deeply (${path})`);
    this.seen.set(path, text);
    this.files.push({ toks: lex(text, path), i: 0, path, name: path, delta: 0, conds: [] });
  }

  get active(): boolean {
    const f = this.files[this.files.length - 1];
    if (!f || !f.conds.length) return true;
    return f.conds[f.conds.length - 1].active;
  }

  /** the next token before macro expansion: pending tokens first, then the files (running directives) */
  raw(): Token {
    if (this.pending.length) return this.pending.pop()!;
    for (;;) {
      const f = this.files[this.files.length - 1];
      if (!f) return { kind: 'eof', text: '', file: '', line: 0, col: 0, space: false, bol: true, hide: null };
      const t = f.toks[f.i];
      if (t.kind === 'eof') {
        if (f.conds.length) fail(f.conds[f.conds.length - 1].pos, 'unterminated conditional directive');
        if (this.files.length === 1) return t;
        this.files.pop();
        continue;
      }
      f.i++;
      if (t.bol && t.kind === 'punct' && t.text === '#') {
        this.directive(f, t);
        continue;
      }
      if (!this.active) continue;
      return t;
    }
  }

  /** the rest of the current directive's line */
  line(f: FileLayer): Token[] {
    const out: Token[] = [];
    while (!f.toks[f.i].bol && f.toks[f.i].kind !== 'eof') out.push(f.toks[f.i++]);
    return out;
  }

  pushFront(toks: Token[]): void {
    for (let k = toks.length - 1; k >= 0; k--) this.pending.push(toks[k]);
  }

  /** the next token after macro expansion */
  next(): Token {
    for (;;) {
      const t = this.raw();
      if (t.kind !== 'id' || t.noexpand) return t;
      if (t.text === '_Pragma') {
        const p = this.raw();
        if (p.text === '(') {
          let d = 1;
          const body: Token[] = [];
          while (d > 0) {
            const x = this.raw();
            if (x.kind === 'eof') fail(tokAt(t), "unterminated _Pragma");
            if (x.text === '(') d++;
            else if (x.text === ')') d--;
            if (d > 0) body.push(x);
          }
          // _Pragma("pack(…)"): as #pragma pack
          if (body.length === 1 && body[0].kind === 'str' && body[0].text.startsWith('"')) this.pragmaPack(JSON.parse(body[0].text) as string);
          continue;
        }
        this.pending.push(p);
        return t;
      }
      const m = this.macros.get(t.text);
      if (!m) return t;
      if (t.hide && t.hide.has(t.text)) return { ...t, noexpand: true };
      if (m.builtin) {
        this.pushFront(m.builtin(t).map(x => ({ ...x, space: t.space })));
        continue;
      }
      if (!m.fn) {
        this.pushFront(this.subst(m, [], union(t.hide, m.name), t));
        continue;
      }
      const p = this.raw();
      if (p.kind !== 'punct' || p.text !== '(') {
        this.pending.push(p);
        return t;
      }
      const { args, close } = this.readArgs(m, t);
      this.pushFront(this.subst(m, args, union(intersect(t.hide, close.hide), m.name), t));
    }
  }

  /** the arguments of a function-like macro invocation, after its `(` */
  readArgs(m: Macro, name: Token): { args: Token[][]; close: Token } {
    const args: Token[][] = [[]];
    let depth = 0;
    for (;;) {
      const t = this.raw();
      if (t.kind === 'eof') fail(tokAt(name), `unterminated argument list invoking macro '${m.name}'`);
      if (t.kind === 'punct') {
        if (t.text === '(') depth++;
        else if (t.text === ')') {
          if (depth === 0) {
            if (args.length === 1 && args[0].length === 0 && m.params.length === 0) args.pop();
            const want = m.params.length;
            if (m.variadic) {
              if (args.length < want - 1) fail(tokAt(name), `macro '${m.name}' requires at least ${want - 1} arguments, but only ${args.length} given`);
              while (args.length < want) args.push([]);
            } else if (args.length !== want)
              fail(tokAt(name), `macro '${m.name}' requires ${want} argument${want === 1 ? '' : 's'}, but ${args.length} given`);
            return { args, close: t };
          }
          depth--;
        } else if (t.text === ',' && depth === 0 && !(m.variadic && args.length === m.params.length)) {
          args.push([]);
          continue;
        }
      }
      args[args.length - 1].push(t);
    }
  }

  /** fully macro-expand a token list on its own (an argument before substitution, a #if or #include line) */
  expandList(toks: Token[]): Token[] {
    const savedPending = this.pending,
      savedFiles = this.files,
      savedOuter = this.outer;
    if (savedFiles.length) this.outer = savedFiles;
    this.pending = [];
    this.files = [];
    this.pushFront(toks);
    const out: Token[] = [];
    try {
      for (;;) {
        const t = this.next();
        if (t.kind === 'eof') break;
        out.push(t);
      }
    } finally {
      this.pending = savedPending;
      this.files = savedFiles;
      this.outer = savedOuter;
    }
    return out;
  }

  /** substitute the arguments into a macro's body, paste, and add the hide set (6.10.3.1–6.10.3.3) */
  subst(m: Macro, args: Token[][], hs: Set<string>, origin: Token): Token[] {
    const body = m.body;
    const index = (t: Token) => (t.kind === 'id' ? m.params.indexOf(t.text) : -1);
    const expanded = new Map<number, Token[]>();
    const exp = (k: number) => {
      let e = expanded.get(k);
      if (!e) expanded.set(k, (e = this.expandList(args[k])));
      return e;
    };
    const PASTE: Token = { ...origin, kind: 'punct', text: '##', hide: null };
    const placemarker = (): Token => ({ ...origin, kind: 'placemarker', text: '', hide: null });
    const out: Token[] = [];
    const isPaste = (t: Token | undefined) => !!t && t.kind === 'punct' && t.text === '##';
    for (let i = 0; i < body.length; i++) {
      const t = body[i];
      if (m.fn && t.kind === 'punct' && t.text === '#' && i + 1 < body.length && index(body[i + 1]) >= 0) {
        const a = args[index(body[i + 1])];
        out.push({ ...t, kind: 'str', text: stringize(a), space: t.space, hide: null });
        i++;
        continue;
      }
      if (isPaste(t) && i > 0 && i + 1 < body.length) {
        // GNU: `, ## __VA_ARGS__` drops the comma when there are no variadic arguments, and pastes nothing when
        // there are (the arguments follow the comma, unexpanded, as operands of ## are; the rescan expands them)
        const nx = body[i + 1];
        if (m.variadic && nx.text === '__VA_ARGS__' && index(nx) >= 0 && out.length && out[out.length - 1].text === ',') {
          if (args[index(nx)].length === 0) {
            out.pop();
            i++;
          }
          continue;
        }
        out.push(PASTE);
        continue;
      }
      const k = index(t);
      if (k >= 0) {
        const operand = isPaste(body[i + 1]) || (i > 0 && isPaste(body[i - 1]));
        const toks = operand ? args[k] : exp(k);
        if (toks.length === 0) {
          if (operand) out.push(placemarker());
          continue;
        }
        toks.forEach((x, j) => out.push({ ...x, space: j === 0 ? t.space : x.space }));
        continue;
      }
      out.push({ ...t });
    }
    // pasting, left to right
    const pasted: Token[] = [];
    for (let i = 0; i < out.length; i++) {
      const t = out[i];
      if (t === PASTE) {
        const left = pasted.pop();
        const right = out[++i];
        if (!left || !right) fail(tokAt(origin), "'##' cannot appear at either end of a macro expansion");
        if (left!.kind === 'placemarker') pasted.push(right);
        else if (right.kind === 'placemarker') pasted.push(left!);
        else {
          const r = relexOne(left!.text + right.text, left!);
          if (!r) fail(tokAt(origin), `pasting formed '${left!.text}${right.text}', an invalid preprocessing token`);
          pasted.push(r!);
        }
        continue;
      }
      pasted.push(t);
    }
    const res: Token[] = [];
    for (const t of pasted) {
      if (t.kind === 'placemarker') continue;
      res.push({
        ...t,
        file: origin.file,
        line: origin.line,
        col: origin.col,
        bol: false,
        hide: t.hide ? new Set([...t.hide, ...hs]) : new Set(hs),
      });
    }
    if (res.length) res[0] = { ...res[0], space: origin.space };
    return res;
  }

  // ------------------------------------------------------------------ directives
  directive(f: FileLayer, hash: Token): void {
    const nameTok = f.toks[f.i];
    if (nameTok.bol || nameTok.kind === 'eof') return; // the null directive
    const name = nameTok.text;
    const conds = f.conds;
    const top = conds[conds.length - 1];
    const active = this.active;
    if (!active && !['if', 'ifdef', 'ifndef', 'elif', 'else', 'endif'].includes(name)) {
      this.line(f);
      return;
    }
    f.i++;
    const pos = tokAt(nameTok);
    switch (name) {
      case 'define':
        return this.define(this.line(f), pos);
      case 'undef': {
        const l = this.line(f);
        if (!l.length || l[0].kind !== 'id') fail(pos, 'macro name missing');
        this.macros.delete(l[0].text);
        return;
      }
      case 'include':
      case 'include_next':
        return this.include(f, this.line(f), pos, name === 'include_next');
      case 'if':
      case 'ifdef':
      case 'ifndef': {
        const l = this.line(f);
        let v = false;
        if (active) {
          if (name === 'if') v = this.evalIf(l, pos);
          else {
            if (!l.length || l[0].kind !== 'id') fail(pos, 'macro name missing');
            v = this.macros.has(l[0].text) === (name === 'ifdef');
          }
        }
        conds.push({ active: active && v, taken: v, outer: active, sawElse: false, pos });
        return;
      }
      case 'elif': {
        const l = this.line(f);
        if (!top) fail(pos, '#elif without #if');
        if (top.sawElse) fail(pos, '#elif after #else');
        if (top.taken || !top.outer) top.active = false;
        else {
          const v = this.evalIf(l, pos);
          top.active = v;
          top.taken = v;
        }
        return;
      }
      case 'else':
        this.line(f);
        if (!top) fail(pos, '#else without #if');
        if (top.sawElse) fail(pos, '#else after #else');
        top.sawElse = true;
        top.active = top.outer && !top.taken;
        top.taken = true;
        return;
      case 'endif':
        this.line(f);
        if (!top) fail(pos, '#endif without #if');
        conds.pop();
        return;
      case 'line': {
        const l = this.expandList(this.line(f));
        if (!l.length || l[0].kind !== 'num' || !/^\d+$/.test(l[0].text)) fail(pos, '#line directive requires a positive integer argument');
        // the line after the directive is the given number
        f.delta = Number(l[0].text) - (nameTok.line + 1);
        if (l[1] && l[1].kind === 'str') f.name = JSON.parse(l[1].text);
        return;
      }
      case 'error':
        fail(pos, `#error ${spell(this.line(f))}`);
        return;
      case 'warning':
        this.line(f);
        return;
      case 'pragma': {
        const l = this.line(f);
        if (l.length && l[0].text === 'once') this.once.add(f.path);
        if (l.length && l[0].text === 'pack') this.pragmaPack(spell(l));
        // #pragma push_macro("NAME") / pop_macro("NAME") (GCC, clang, MSVC): save a macro's definition (or that it
        // has none), and restore the last one saved; the operands are not macro-expanded
        if (l.length >= 4 && (l[0].text === 'push_macro' || l[0].text === 'pop_macro') && l[1].text === '(' && l[2].kind === 'str') {
          const name = l[2].text.slice(1, -1);
          let stack = this.pushed.get(name);
          if (!stack) this.pushed.set(name, (stack = []));
          if (l[0].text === 'push_macro') stack.push(this.macros.get(name));
          else if (stack.length) {
            const m = stack.pop();
            if (m) this.macros.set(name, m);
            else this.macros.delete(name);
          }
        }
        return;
      }
      case 'ident':
      case 'sccs':
        this.line(f);
        return;
      default:
        if (nameTok.kind === 'num') {
          // GNU line marker: # 12 "file"
          this.line(f);
          return;
        }
        fail(pos, `invalid preprocessing directive #${name}`);
    }
  }

  /**
   * `#pragma pack` (GCC, clang, MSVC): pack(N) makes N the largest alignment of the members of the structs defined
   * after it, pack() goes back to the natural alignments, pack(push[, N]) saves the value (then sets N), pack(pop)
   * restores the last one saved. Each token carries the value in effect (Token.pack); sema lays a struct out with its
   * `{`'s. Other forms (pack(show), identifiers) change nothing.
   */
  pragmaPack(text: string): void {
    const m = /^\s*pack\s*\((.*)\)\s*$/.exec(text);
    if (!m) return;
    const args = m[1].split(',').map(a => a.trim()).filter(a => a !== '');
    const n = args.map(a => (/^\d+$/.test(a) ? Number(a) : null)).find(x => x !== null);
    if (args[0] === 'push') {
      this.packStack.push(this.pack);
      if (n !== undefined && n !== null) this.pack = n;
    } else if (args[0] === 'pop') {
      if (this.packStack.length) this.pack = this.packStack.pop();
      if (n !== undefined && n !== null) this.pack = n;
    } else if (!args.length) this.pack = undefined;
    else if (n !== undefined && n !== null) this.pack = n;
  }

  define(l: Token[], pos: Pos): void {
    if (!l.length || l[0].kind !== 'id') fail(pos, 'macro name missing');
    const name = l[0].text;
    if (name === 'defined') fail(tokAt(l[0]), "'defined' cannot be used as a macro name");
    let i = 1;
    const params: string[] = [];
    let fn = false,
      variadic = false;
    if (l[1] && l[1].text === '(' && !l[1].space) {
      fn = true;
      i = 2;
      if (l[i] && l[i].text === ')') i++;
      else
        for (;;) {
          const t = l[i];
          if (!t) fail(pos, "missing ')' in macro parameter list");
          if (t.text === '...') {
            params.push('__VA_ARGS__');
            variadic = true;
            i++;
          } else if (t.kind === 'id') {
            if (params.includes(t.text)) fail(tokAt(t), `duplicate macro parameter name '${t.text}'`);
            params.push(t.text);
            i++;
            if (l[i] && l[i].text === '...') {
              variadic = true; // GNU named variadic parameter: args...
              i++;
            }
          } else fail(tokAt(t), 'invalid macro parameter');
          const sep = l[i++];
          if (!sep) fail(pos, "missing ')' in macro parameter list");
          if (sep.text === ')') break;
          if (sep.text !== ',' || variadic) fail(tokAt(sep), "expected ',' or ')' in macro parameter list");
        }
    }
    const body = l.slice(i).map(t => ({ ...t }));
    if (body.length) body[0].space = false;
    if (fn)
      body.forEach((t, k) => {
        if (t.text === '#' && t.kind === 'punct' && !(body[k + 1] && params.includes(body[k + 1].text)))
          fail(tokAt(t), "'#' is not followed by a macro parameter");
      });
    if (body.length && (body[0].text === '##' || body[body.length - 1].text === '##'))
      fail(tokAt(body[0]), "'##' cannot appear at either end of a macro expansion");
    this.macros.set(name, { name, fn, params, variadic, body });
  }

  include(f: FileLayer, l: Token[], pos: Pos, next = false): void {
    let toks = l;
    if (toks.length && toks[0].kind !== 'str' && toks[0].text !== '<') toks = this.expandList(toks);
    if (!toks.length) fail(pos, 'expected "FILENAME" or <FILENAME>');
    let name: string, angled: boolean;
    if (toks[0].kind === 'str') {
      name = toks[0].text.slice(1, -1);
      angled = false;
    } else if (toks[0].text === '<') {
      let k = 1;
      name = '';
      while (k < toks.length && toks[k].text !== '>') {
        if (k > 1 && toks[k].space) name += ' ';
        name += toks[k++].text;
      }
      if (k >= toks.length) fail(pos, 'expected >');
      angled = true;
    } else return fail(pos, 'expected "FILENAME" or <FILENAME>');
    const r = this.resolve(name, angled, f.path, next);
    if (!r) fail(pos, `'${name}' file not found`);
    if (this.once.has(r!.path)) return;
    this.pushFile(r!.text, r!.path);
  }

  // ------------------------------------------------------------------ #if
  evalIf(l: Token[], pos: Pos): boolean {
    // `defined X` and `defined(X)` before expansion, __has_include and friends
    const pre: Token[] = [];
    for (let i = 0; i < l.length; i++) {
      const t = l[i];
      const one = (v: boolean): Token => ({ ...t, kind: 'num', text: v ? '1' : '0', hide: null });
      if (t.kind === 'id' && t.text === 'defined') {
        let n = l[i + 1];
        let paren = false;
        if (n && n.text === '(') {
          paren = true;
          n = l[i + 2];
        }
        if (!n || n.kind !== 'id') fail(tokAt(t), "macro name missing after 'defined'");
        if (paren && (!l[i + 3] || l[i + 3].text !== ')')) fail(tokAt(t), "missing ')' after 'defined'");
        pre.push(one(this.macros.has(n.text)));
        i += paren ? 3 : 1;
        continue;
      }
      if (t.kind === 'id' && /^__has_(include|include_next|attribute|builtin|feature|extension|c_attribute|declspec_attribute|cpp_attribute|warning)$/.test(t.text)) {
        if (!l[i + 1] || l[i + 1].text !== '(') fail(tokAt(t), `missing '(' after '${t.text}'`);
        let k = i + 2,
          d = 1;
        const inner: Token[] = [];
        for (; k < l.length; k++) {
          if (l[k].text === '(') d++;
          if (l[k].text === ')' && --d === 0) break;
          inner.push(l[k]);
        }
        let v = false;
        if (t.text.startsWith('__has_include')) {
          const from = this.files[this.files.length - 1].path,
            next = t.text === '__has_include_next';
          if (inner[0] && inner[0].kind === 'str') v = !!this.resolve(inner[0].text.slice(1, -1), false, from, next);
          else if (inner[0] && inner[0].text === '<') v = !!this.resolve(spell(inner.slice(1, -1)).replace(/ /g, ''), true, from, next);
        } else if (t.text === '__has_builtin') v = !!inner[0] && HAS_BUILTIN.has(inner[0].text);
        else if (t.text === '__has_attribute') v = !!inner[0] && HAS_ATTRIBUTE.has(inner[0].text.replace(/^__(.*)__$/, '$1'));
        pre.push(one(v));
        i = k;
        continue;
      }
      pre.push(t);
    }
    const toks = this.expandList(pre);
    const e = new IfEval(toks, pos);
    const v = e.expr();
    if (e.i < toks.length) fail(tokAt(toks[e.i]), `token is not a valid binary operator in a preprocessor subexpression`);
    return v.v !== 0n;
  }
}

const HAS_BUILTIN = new Set([
  '__builtin_va_start', '__builtin_va_end', '__builtin_va_arg', '__builtin_va_copy', '__builtin_offsetof', '__builtin_sqrt',
  '__builtin_sqrtf', '__builtin_fabs', '__builtin_fabsf', '__builtin_expect', '__builtin_unreachable', '__builtin_trap',
  '__builtin_clz', '__builtin_ctz', '__builtin_popcount', '__builtin_memcpy', '__builtin_memset', '__builtin_abort',
  '__builtin_prefetch', '__builtin_ffs', '__builtin_parity', '__builtin_clrsb', '__builtin_signbit', '__builtin_isinf',
  '__builtin_isnan', '__builtin_alloca', '__builtin_choose_expr', '__builtin_add_overflow', '__builtin_sub_overflow',
  '__builtin_mul_overflow', '__builtin_memcmp', '__builtin_strlen', '__builtin_strcmp', '__builtin_printf',
]);
const HAS_ATTRIBUTE = new Set(['visibility', 'export_name', 'import_module', 'import_name', 'aligned', 'packed', 'noreturn', 'unused', 'used', 'always_inline', 'noinline', 'const', 'pure']);

/** `#` applied to an argument: its spelling as a string literal, with `"` and `\` escaped inside literals (6.10.3.2) */
function stringize(toks: readonly Token[]): string {
  let s = '';
  toks.forEach((t, k) => {
    if (k > 0 && t.space) s += ' ';
    s += t.kind === 'str' || t.kind === 'char' ? t.text.replace(/[\\"]/g, c => '\\' + c) : t.text;
  });
  return `"${s}"`;
}

// ------------------------------------------------------------------ #if expressions, in intmax_t/uintmax_t
interface PV {
  v: bigint;
  u: boolean;
}
const S64 = (x: bigint) => BigInt.asIntN(64, x);
const U64 = (x: bigint) => BigInt.asUintN(64, x);

/** the value of a pp-number in #if (an integer constant), or of a character constant */
export function ppNumberValue(t: Token): PV {
  if (t.kind === 'char') return { v: BigInt(charValue(t.text, tokAt(t))), u: false };
  const m = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[0-7]*|[1-9][0-9]*)([uUlL]*)$/.exec(t.text);
  if (!m) fail(tokAt(t), `invalid integer constant '${t.text}' in preprocessor expression`);
  const digits = m![1];
  let v: bigint;
  if (/^0[bB]/.test(digits)) v = BigInt(digits);
  else if (/^0[xX]/.test(digits)) v = BigInt(digits);
  else if (digits.length > 1 && digits[0] === '0') v = BigInt('0o' + digits.slice(1));
  else v = BigInt(digits);
  const u = /[uU]/.test(m![2]) || v > 0x7fffffffffffffffn;
  return { v: u ? U64(v) : S64(v), u };
}

/** the value of a character constant: an int (a plain char constant is a char, sign-extended; 'ab' is multi-char) */
export function charValue(text: string, pos: Pos): number {
  const prefix = text[0] === "'" ? '' : text.slice(0, text.indexOf("'"));
  const body = text.slice(prefix.length + 1, -1);
  const units = decodeEscapes(body, pos, prefix === '' ? 8 : prefix === 'u' ? 16 : 32);
  if (units.length === 0) fail(pos, 'empty character constant');
  if (prefix === '') {
    if (units.length === 1) return (units[0] << 24) >> 24;
    let v = 0;
    for (const c of units) v = (v << 8) | (c & 0xff);
    return v | 0;
  }
  return prefix === 'u' ? units[units.length - 1] & 0xffff : units[units.length - 1] | 0;
}

/** decode the escapes of a literal's body into code units of `bits` bits (UTF-8 for 8, UTF-16 for 16, UTF-32 for 32) */
/**
 * a source file's bytes as text: UTF-8, except that a byte which is not part of a valid UTF-8 sequence becomes the
 * lone surrogate U+DC00 + byte (Python's "surrogateescape"), which a string literal turns back into that byte, as
 * GCC passes such bytes through (gcc torture 20000227-1: "\0\377" written with a raw 0xff byte)
 */
export function decodeSource(b: Uint8Array): string {
  const strict = new TextDecoder('utf-8', { fatal: true });
  try {
    return strict.decode(b);
  } catch {
    // decoded piece by piece below
  }
  let s = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i];
    const n = c < 0x80 ? 0 : c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : -1;
    if (n === 0) {
      s += String.fromCharCode(c);
      i++;
      continue;
    }
    if (n > 0 && i + n < b.length) {
      try {
        s += strict.decode(b.subarray(i, i + n + 1));
        i += n + 1;
        continue;
      } catch {
        // not a valid sequence: the byte alone
      }
    }
    s += String.fromCharCode(0xdc00 + c);
    i++;
  }
  return s;
}

export function decodeEscapes(body: string, pos: Pos, bits: 8 | 16 | 32): number[] {
  const out: number[] = [];
  const mask = bits === 32 ? 0xffffffff : (1 << bits) - 1;
  const pushCode = (cp: number) => {
    // a raw byte of the source that was not UTF-8 (decodeSource) stands for itself
    if (cp >= 0xdc80 && cp <= 0xdcff) out.push(cp - 0xdc00);
    else if (bits === 8) {
      if (cp < 0x80) out.push(cp);
      else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
      else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else if (bits === 16 && cp >= 0x10000) {
      const c = cp - 0x10000;
      out.push(0xd800 | (c >> 10), 0xdc00 | (c & 0x3ff));
    } else out.push(cp);
  };
  for (let i = 0; i < body.length; ) {
    const c = body[i];
    if (c !== '\\') {
      const cp = body.codePointAt(i)!;
      pushCode(cp);
      i += cp > 0xffff ? 2 : 1;
      continue;
    }
    const e = body[i + 1];
    i += 2;
    const simple: Record<string, number> = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, e: 27, '\\': 92, "'": 39, '"': 34, '?': 63 };
    if (e in simple) out.push(simple[e]);
    else if (e >= '0' && e <= '7') {
      let v = parseInt(e, 8),
        k = 0;
      while (k < 2 && body[i] >= '0' && body[i] <= '7') {
        v = v * 8 + parseInt(body[i], 8);
        i++;
        k++;
      }
      out.push(v & mask);
    } else if (e === 'x') {
      let v = 0,
        k = 0;
      while (/[0-9a-fA-F]/.test(body[i] ?? '')) {
        v = (v * 16 + parseInt(body[i], 16)) % 0x100000000;
        i++;
        k++;
      }
      if (!k) fail(pos, '\\x used with no following hex digits');
      out.push(v & mask);
    } else if (e === 'u' || e === 'U') {
      const n = e === 'u' ? 4 : 8;
      const hex = body.slice(i, i + n);
      if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== n) fail(pos, 'incomplete universal character name');
      i += n;
      pushCode(parseInt(hex, 16));
    } else fail(pos, `unknown escape sequence '\\${e}'`);
  }
  return out;
}

class IfEval {
  declare toks: Token[];
  declare i: number;
  declare pos: Pos;
  /** nested evaluation is skipped (the unevaluated arm of &&, ||, ?:): division by zero is not an error there */
  declare skip: number;
  constructor(toks: Token[], pos: Pos) {
    this.toks = toks;
    this.i = 0;
    this.pos = pos;
    this.skip = 0;
  }
  peek(): string {
    const t = this.toks[this.i];
    return t ? (t.kind === 'punct' ? t.text : '') : '';
  }
  at(): Pos {
    const t = this.toks[this.i] ?? this.toks[this.toks.length - 1];
    return t ? tokAt(t) : this.pos;
  }
  expr(): PV {
    let v = this.cond();
    while (this.peek() === ',') {
      this.i++;
      v = this.cond();
    }
    return v;
  }
  cond(): PV {
    const c = this.bin(0);
    if (this.peek() !== '?') return c;
    this.i++;
    const t = c.v !== 0n;
    if (!t) this.skip++;
    const a = this.expr();
    if (!t) this.skip--;
    if (this.peek() !== ':') fail(this.at(), "expected ':' in preprocessor expression");
    this.i++;
    if (t) this.skip++;
    const b = this.cond();
    if (t) this.skip--;
    const u = a.u || b.u;
    const r = t ? a : b;
    return { v: u ? U64(r.v) : r.v, u };
  }
  static PREC: Record<string, number> = {
    '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
  };
  bin(min: number): PV {
    let l = this.unary();
    for (;;) {
      const op = this.peek();
      const p = IfEval.PREC[op];
      if (!p || p <= min) return l;
      this.i++;
      if (op === '&&' || op === '||') {
        const short = op === '&&' ? l.v === 0n : l.v !== 0n;
        if (short) this.skip++;
        const r = this.bin(p);
        if (short) this.skip--;
        l = { v: op === '&&' ? BigInt(l.v !== 0n && r.v !== 0n) : BigInt(l.v !== 0n || r.v !== 0n), u: false };
        continue;
      }
      const r = this.bin(p);
      l = this.apply(op, l, r);
    }
  }
  apply(op: string, l: PV, r: PV): PV {
    const shift = op === '<<' || op === '>>';
    const u = shift ? l.u : l.u || r.u;
    const a = u ? U64(l.v) : l.v,
      b = u && !shift ? U64(r.v) : r.v;
    const wrap = (x: bigint) => (u ? U64(x) : S64(x));
    const bool = (x: boolean): PV => ({ v: x ? 1n : 0n, u: false });
    switch (op) {
      case '*':
        return { v: wrap(a * b), u };
      case '/':
      case '%':
        if (b === 0n) {
          if (this.skip) return { v: 0n, u };
          fail(this.at(), 'division by zero in preprocessor expression');
        }
        return { v: wrap(op === '/' ? a / b : a % b), u };
      case '+':
        return { v: wrap(a + b), u };
      case '-':
        return { v: wrap(a - b), u };
      case '<<':
        return { v: wrap(a << (b & 63n)), u };
      case '>>':
        return { v: wrap(a >> (b & 63n)), u };
      case '<':
        return bool(a < b);
      case '>':
        return bool(a > b);
      case '<=':
        return bool(a <= b);
      case '>=':
        return bool(a >= b);
      case '==':
        return bool(a === b);
      case '!=':
        return bool(a !== b);
      case '&':
        return { v: wrap(a & b), u };
      case '^':
        return { v: wrap(a ^ b), u };
      case '|':
        return { v: wrap(a | b), u };
    }
    return fail(this.at(), `bad operator ${op}`);
  }
  unary(): PV {
    const t = this.toks[this.i];
    if (!t) fail(this.pos, 'expected value in expression');
    if (t.kind === 'punct') {
      this.i++;
      switch (t.text) {
        case '(': {
          const v = this.expr();
          if (this.peek() !== ')') fail(this.at(), "expected ')' in preprocessor expression");
          this.i++;
          return v;
        }
        case '+':
          return this.unary();
        case '-': {
          const v = this.unary();
          return { v: v.u ? U64(-v.v) : S64(-v.v), u: v.u };
        }
        case '~': {
          const v = this.unary();
          return { v: v.u ? U64(~v.v) : S64(~v.v), u: v.u };
        }
        case '!':
          return { v: this.unary().v === 0n ? 1n : 0n, u: false };
      }
      fail(tokAt(t), `invalid token at start of a preprocessor expression`);
    }
    this.i++;
    if (t.kind === 'num' || t.kind === 'char') return ppNumberValue(t);
    if (t.kind === 'id') return { v: t.text === 'true' ? 1n : 0n, u: false };
    if (t.kind === 'str') fail(tokAt(t), 'string literal in preprocessor expression');
    return fail(tokAt(t), `invalid token '${t.text}' in preprocessor expression`);
  }
}

export { CError };
