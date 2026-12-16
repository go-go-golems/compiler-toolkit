import type { MidProgram } from '@go-go-golems/ctk-mid';
import { withWindowImage } from './window-image.ts';

export interface NativeWindow {
  /** Size of the linked ELF image in bytes. */
  readonly bytes: number;
  /** Borrow the first words[index] lanes until this synchronous call returns. */
  invoke(index: number, frame: BigInt64Array): void;
  /** Release this handle's reference to the image. Repeated closes are harmless. */
  close(): void;
}

/** Compile trusted, fixed-memory Mid leaves for this Linux Node process.
 * Each defined function is an exported () -> () and uses only the declared
 * word range of a non-shared signed array. See the Run README for the subset. */
export function nativeWindow(program: MidProgram, words: readonly number[]): NativeWindow {
  return withWindowImage(program, words, open => open());
}
