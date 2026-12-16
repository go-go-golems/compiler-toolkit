import type { MidProgram } from '@go-go-golems/ctk-mid';

/** One linked image. The caller owns each supplied frame for the duration
 * of a synchronous invoke. No borrowed storage survives the call. */
export interface NativeWindow {
  readonly bytes: number;
  invoke(index: number, frame: BigInt64Array): void;
  close(): void;
}

export type WindowLink = (program: MidProgram, words: readonly number[]) => NativeWindow;

// Do not close over the compilation input in a returned method. Each
// partition keeps only the receiver, range and a common release count.
function partition(owner: { image: NativeWindow; remaining: number }, base: number, count: number): NativeWindow {
  let open = true;
  return {
    bytes: owner.image.bytes,
    invoke(index, frame) {
      if (!open) throw Error('window partition is closed');
      if (!Number.isInteger(index) || index < 0 || index >= count)
        throw Error('invalid window partition function index');
      owner.image.invoke(base + index, frame);
    },
    close() {
      if (!open) return;
      open = false;
      if (--owner.remaining === 0) owner.image.close();
    },
  };
}

/** Link one checked program and distribute disjoint contiguous function
 * ranges among independent owners. Each list specifies one owner's frame
 * widths, in local function order. Every handle reports the full image size. */
export function linkWindows(link: WindowLink, program: MidProgram, groups: readonly (readonly number[])[]): NativeWindow[] {
  const widths = Array.from(groups, group => Array.from(group));
  const sizes = widths.map(group => group.length);
  const words = widths.flat();
  if (!sizes.length || sizes.includes(0) || words.length !== program.module.funcs.length)
    throw Error('window groups must partition the defined functions');
  const image = link(program, words);
  if (sizes.length === 1) return [image];
  const owner = { image, remaining: sizes.length };
  let base = 0;
  return sizes.map(size => {
    const handle = partition(owner, base, size);
    base += size;
    return handle;
  });
}
