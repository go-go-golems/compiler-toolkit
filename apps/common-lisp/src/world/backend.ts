import type { StageGraph } from '@go-go-golems/compiler-toolkit';
import type { Bytecode } from './bytecode.ts';
import type { CoreProgram } from './core.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

/** The two stages common to source compilation and relocated units. */
export type FormStages = { core: CoreProgram; bytecode: Bytecode };
export type FormGraph<N extends FormStages = FormStages> = StageGraph<N>;

/** A linked unit owns its resources until its pool dies or the session closes.
 * Returning undefined declines a call before any effect. [] returns zero values. */
export interface Executable {
  invoke(id: number, args: readonly Word[]): Word[] | undefined;
  close?(): void;
}

export interface Backend {
  compile<N extends FormStages>(graph: FormGraph<N>, world: World, original: (name: Word) => boolean): Executable | undefined;
}
