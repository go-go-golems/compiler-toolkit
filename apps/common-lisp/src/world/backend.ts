import type { StageGraph } from '@go-go-golems/compiler-toolkit';
import type { Bytecode, Instruction } from './bytecode.ts';
import type { CoreProgram, Span } from './core.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

/** The two stages common to source compilation and relocated units. */
export type FormStages = { core: CoreProgram; bytecode: Bytecode };
export type FormGraph<N extends FormStages = FormStages> = StageGraph<N>;

export interface RegionEvent extends Request, Span {
  readonly id: number;
  readonly entry: number;
  readonly op: Instruction['op'];
}

/** A linked unit owns its resources until its pool dies or the session closes.
 * A resume publishes values and requests one machine operation. */
export interface Executable {
  readonly bytes: number;
  readonly observe?: (event: RegionEvent) => void;
  resume(id: number, frame: Activation): Request;
  close(): void;
}

export type Original = (name: Word, current: Word) => boolean;

export interface Backend {
  compile<N extends FormStages>(graph: FormGraph<N>, world: World, original: Original): Executable | undefined;
}

/** The machine owns this state even while a generated region runs. */
export interface Activation {
  readonly pc: number;
  readonly args: ReadonlyMap<number, Word>;
  readonly slots: Map<number, Word>;
  readonly locals: number[];
  readonly stack: Word[][];
}

/** One completed region, stopping immediately before the operation at pc.
 * Word counts include Lisp values in both directions, not raw metadata. */
export interface Request {
  readonly pc: number;
  /** Did this region enter generated code before requesting the service? */
  readonly invoked: boolean;
  readonly steps: number;
  readonly fast: number;
  readonly misses: number;
  readonly kernel: -1 | 0 | 1;
  readonly wordsIn: number;
  readonly wordsOut: number;
}
