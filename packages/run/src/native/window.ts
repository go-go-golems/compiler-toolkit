import type { MidProgram } from '@go-go-golems/ctk-mid';
import type { NativeWindow } from '../window.ts';
import { withWindowImage } from './window-image.ts';
export type { NativeWindow } from '../window.ts';

/** Compile trusted, fixed-memory Mid leaves for this Linux Node process.
 * Each defined function is an exported () -> () and uses only the declared
 * word range of a non-shared signed array. See the Run README for the subset. */
export function nativeWindow(program: MidProgram, words: readonly number[]): NativeWindow {
  return withWindowImage(program, words, open => open());
}

export { windowStore } from './window-store.ts';
export type { WindowStore } from './window-store.ts';
