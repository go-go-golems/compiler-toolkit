import { tk } from '@go-go-golems/compiler-toolkit';
import type { Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { runtimeImage } from '../runtime-image.ts';
import { Image, STATE } from '../image.ts';
import { checkedRuntime, fieldOffset } from '../rtq/classes.ts';
import { HEAP_OBJECT_TAG, TAGGING } from '../rtq/representation.ts';
import { PAGE } from '../rtq/globals.ts';
import { RuntimeModule } from '../rtq/module.ts';
import { lower } from '../rtq/lower.ts';
import { HEAP_BYTES, MAX_PAGES, ROOT_STACK_BYTES } from './abi.ts';
import type { WholeOptions } from './program.ts';
import type { IcContext } from '../ic/context.ts';

type Block = TkBlock<any>;
type AnyFn = Fn<any>;

export function wholeRuntime(strict: boolean, opts: WholeOptions) {
  const m = new RuntimeModule(TAGGING, { pages: 1, maxPages: MAX_PAGES, start: 0 });
  m.gc = { ...opts.gc };
  m.strict = strict;
  m.importFunction('wasi_snapshot_preview1', 'fd_write', ['i32', 'i32', 'i32', 'i32'], ['i32']);
  if (opts.stdin) m.importFunction('wasi_snapshot_preview1', 'fd_read', ['i32', 'i32', 'i32', 'i32'], ['i32']);
  m.importFunction('wasi_snapshot_preview1', 'clock_time_get', ['i32', 'i64', 'i32'], ['i32']);
  const image = runtimeImage();
  image.stdin = !!opts.stdin;
  m.image = image;
  image.tableIndex = n => m.tableIndex(n);
  const builtins = new Set(lower(checkedRuntime(), m));
  return { m, image, builtins };
}

export function installFeedback(image: Image, icEntries: number, cells: number): IcContext {
  const functions = new Map<string, number>();
  for (const [f, n] of image.builtinFunctions) if (!functions.has(n)) functions.set(n, f);
  const ic: IcContext = { vector: image.fixedArray(new Array(4 * Math.max(1, icEntries)).fill(0)), state: image.object('RuntimeState'), global: image.object('GlobalObject'), functionOf: n => functions.get(n) ?? 0, emptyObjectMap: image.object('ObjectFunctionMap'), cells };
  image.setTagged(ic.state - HEAP_OBJECT_TAG, fieldOffset('FixedArray', 'objects') + 8 * STATE.feedbackVector, ic.vector);
  if (cells) image.setTagged(ic.state - HEAP_OBJECT_TAG, fieldOffset('FixedArray', 'objects') + 8 * STATE.mapCells, cells);
  return ic;
}

export function finishImage(m: RuntimeModule, image: Image, main: number, counters: number | null): void {
  m.builtin('_start', [], [], rt => {
    const closure = rt.call('CreateClosure', rt.taggedConst(main), rt.imageObject('NativeContext'));
    rt.call('RunMain', closure);
    if (counters !== null) rt.call('DumpBailouts', rt.taggedConst(counters));
    rt.ret();
  });
  m.exported = n => n === '_start';
  // the memory: the image, the root stack, then the heap
  const { datas, end } = image.finish();
  m.datas.push(...datas);
  const base = Math.ceil(end / 8) * 8;
  m.gc.image = { end, objects: image.objects };
  m.memory.rootStack = { base, size: ROOT_STACK_BYTES };
  m.memory.start = base + ROOT_STACK_BYTES;
  m.memory.pages = Math.ceil((m.memory.start + HEAP_BYTES) / PAGE);
}

export function removeDeadBlocks(fn: AnyFn): void {
  const rpo = tk.std.depthFirst(fn).rpo as Block[];
  if (rpo.length === fn.blocks.length) return;
  const live = new Set(rpo);
  fn.removeBlocks((fn.blocks as Block[]).filter(x => !live.has(x)));
  fn.orderBlocks(rpo);
}
