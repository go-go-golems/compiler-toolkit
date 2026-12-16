// Restrict the compiler-owned Mid sent to a synchronous, in-process entry.
// The usual native host executes arbitrary guests behind a process boundary.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileMid } from '@go-go-golems/ctk-backend';
import { I32_BIN, I32_REL, I32_TEST, I32_UN, I64_BIN, I64_REL, I64_TEST, I64_UN, MULH_OPS, OVERFLOW_OPS, SIGN_EXT, TRAPPING, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram, ModuleMeta } from '@go-go-golems/ctk-mid';
import { PAGE } from '../runtime.ts';
import { assembleSo, buildNodeAddon, hostTarget, NATIVE_SRC } from './build.ts';
import type { NativeWindow } from './window.ts';

const WORD = BigInt64Array.BYTES_PER_ELEMENT;
const allowed = new Set<string>([
  'arg', 'br', 'jump', 'switch', 'ret', 'select', 'i32.const', 'i64.const',
  'i32.wrap_i64', 'i64.extend_i32_s', 'i64.extend_i32_u', ...SIGN_EXT, ...OVERFLOW_OPS, ...MULH_OPS,
  ...I32_TEST, ...I64_TEST, ...I32_REL, ...I64_REL, ...I32_UN, ...I64_UN, ...I32_BIN, ...I64_BIN,
].filter(kind => !TRAPPING.has(kind)));

// Mid verifies value types and SSA. These additional obligations come from
// running without an instance, a guard region or a guest trap handler.
function verifyWindow({ module: m, ir }: MidProgram, words: readonly number[]): void {
  const meta = ir.meta as ModuleMeta;
  if (m.mems.length !== 1 || m.imports.length || m.start !== null || m.globals.length ||
      m.tables.length || m.tags.length || m.elems.length || m.datas.length || meta.imports)
    throw new Error('native window requires one memory and no imports, start, globals, tables, tags or segments');
  const { min } = m.mems[0].limits;
  if (!Number.isInteger(min) || min < 0 || min > 2 ** 32 / PAGE)
    throw new Error('native window requires a wasm32 memory');
  if (!words.length || words.length !== m.funcs.length || words.length !== ir.fns.length)
    throw new Error('native window requires one word count per defined function');
  const exported = new Set<number>();
  for (const e of m.exports) {
    if (e.kind === 'memory' && e.index === 0) continue;
    if (e.kind !== 'func' || !Number.isInteger(e.index) || e.index < 0 || e.index >= words.length)
      throw new Error('invalid native window export ' + e.name);
    exported.add(e.index);
  }
  for (const fn of ir.fns) {
    const i = fn.meta.index as number;
    const type = m.types[m.funcs[i]], signature = meta.funcTypes[i];
    if (!exported.delete(i) || fn.name !== meta.fnNames[i] || !type || type.params.length || type.results.length ||
        !signature || signature.params.length || signature.results.length ||
        fn.params.length || fn.meta.params.length || fn.meta.results.length)
      throw new Error(fn.name + ': native window requires an exported () -> () function');
    const width = words[i];
    if (!Number.isInteger(width) || width < 0 || width > min * PAGE / WORD)
      throw new Error(fn.name + ': invalid native window word count');
    for (const v of fn.values()) {
      if (v.kind === 'i64.load' || v.kind === 'i64.store') {
        const base = v.args[0], { offset, align } = v.attrs;
        // Memory32 zero-extends the base. For x & mask every possible
        // address is at most the unsigned mask, including negative x. A
        // variable base can also be zero, so the offset must align alone.
        const bound = base.kind === 'i32.const' ? base :
          base.kind === 'i32.and' ? base.args.find(a => a.kind === 'i32.const') : undefined;
        const high = bound && (bound.attrs.value >>> 0);
        if (high === undefined || !Number.isInteger(offset) || offset < 0 || align !== 3 ||
            (bound !== base && high % WORD) || (high + offset) % WORD || high + offset + WORD > width * WORD)
          throw new Error(fn.name + ': ' + v.kind + ' requires fixed or masked aligned offsets inside the native window');
      } else if (!allowed.has(v.kind)) {
        throw new Error(fn.name + ': native window does not support ' + v.kind);
      } else if (v.kind === 'switch' && v.attrs.cases.some((k: unknown, j: number) => k !== j)) {
        // Both native emitters use the selector directly as a table index.
        throw new Error(fn.name + ': native window switch requires dense cases starting at zero');
      }
    }
  }
  ir.apply(tk.std.verifySSA);
  ir.apply(verifyMid);
}

type Load = (path: string, words: Uint32Array) => Omit<NativeWindow, 'bytes'>;
let loader: Load | undefined;

// The loader's lexical scope also holds the cloned Mid program and assembly
// for stage callbacks. A published method must keep only its N-API receiver.
function loaded(handle: ReturnType<Load>, bytes: number): NativeWindow {
  return { bytes, invoke: (i, frame) => handle.invoke(i, frame), close: () => handle.close() };
}

// An internal store writes only a validated hit to the fresh loader path.
// On a miss, publish only after the loader has checked the descriptor.
type Lookup = (unit: MidProgram, widths: readonly number[], path: string) =>
  { hit: true } | { hit: false; publish(): void };

/** Internal lifetime boundary. The opener is valid only during use. Each
 * opened handle owns a reference to the code, independent of its disk file. */
export function withWindowImage<T>(program: MidProgram, words: readonly number[], use: (open: () => NativeWindow) => T, lookup?: Lookup): T {
  const widths = Array.from(words);
  const unit = { ...program, ir: program.ir.clone() };
  verifyWindow(unit, widths);
  if (process.platform !== 'linux' || (process.arch !== 'x64' && process.arch !== 'arm64'))
    throw new Error('native window requires Linux x64 or arm64');
  const counts = Uint32Array.from(widths);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-window-'));
  try {
    // The loader can still hold an unlinked file. Never reuse its dlopen name.
    const path = join(dir, randomUUID() + '.so');
    const product = lookup?.(unit, widths, path);
    if (!product?.hit) {
      const { asm } = tk.stage('window.target', () => compileMid(unit.module, unit.ir, {
        target: hostTarget(), features: unit.features, verify: true, vectorize: false,
      }));
      // compileMid mutates its private Mid in target preparation. Recheck
      // the operations it selected before assembling or opening the image.
      verifyWindow(unit, widths);
      tk.stage('window.assemble', () => assembleSo(asm, path));
    }
    const bytes = statSync(path).size;
    if (!loader) tk.stage('window.loader', () => {
      const addon = buildNodeAddon(join(dir, 'window.node'), [join(NATIVE_SRC, 'window.c'), '-ldl']);
      loader = createRequire(import.meta.url)(addon) as Load;
    });
    const load = loader!;
    return use(() => {
      let handle!: ReturnType<Load>;
      try {
        // The instrument observes the phase, never the private loader handle.
        // If its after-hook throws, nobody else can release this new reference.
        tk.stage('window.open', () => { handle = load(path, counts); });
        if (product && !product.hit) product.publish();
        return loaded(handle, bytes);
      } catch (cause) {
        handle?.close();
        throw cause;
      }
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
