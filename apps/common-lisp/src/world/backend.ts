import type { bytecodeCompiler } from './bytecode.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

export type FormGraph = ReturnType<typeof bytecodeCompiler>;

/** A linked unit owns its resources until its pool dies or the session closes.
 * Returning undefined declines a call before any effect. [] returns zero values. */
export interface Executable {
  invoke(id: number, args: readonly Word[]): Word[] | undefined;
  close?(): void;
}

export interface Backend {
  compile(graph: FormGraph, world: World, original: (name: Word) => boolean): Executable | undefined;
}
