import { Documented, type StageGraph } from '@go-go-golems/compiler-toolkit';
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
  /** A proved call may bypass this executable without losing observable effects. */
  readonly substitutable?: boolean;
  readonly observe?: (event: RegionEvent) => void;
  resume(id: number, frame: Activation): Request;
  close(): void;
}

/** Machine-owned facts for one synchronous installation. A backend may
 * borrow the current definition to derive a proof, never to root its pool. */
export interface Linkage {
  resolve(name: Word): { target: Word; id: number; core: CoreProgram } | undefined;
  /** Test a known Lisp closure, or the installed primitive when omitted. */
  matches(name: Word, current: Word, expected?: Word): boolean;
}

export interface Backend {
  compile<N extends FormStages>(graph: FormGraph<N>, world: World, linkage: Linkage): Executable | undefined;
}

/** One offer to compile a program. Index zero runs its initializer. */
export interface ProgramEntry extends Readonly<Span> {
  readonly id: number;
  /** Entry count for this program pool, across all its lambdas. */
  readonly calls: number;
}

export type EntrySelector = (entry: ProgramEntry) => boolean;

/** Schedule a backend on the first accepted call to each installed program. */
export class EntryPlan extends Documented<{ filtered: boolean }> {
  private readonly backend: Backend;
  private select?: EntrySelector;

  constructor(backend: Backend) {
    super();
    this.backend = backend;
    this.doc(({ params }) => ({ summary: params.filtered
      ? 'Compile this program on the first entry accepted by the selector.'
      : 'Compile this program on its first entry.' }));
  }

  /** Replace the predicate for future installations. A declined call uses bytecode. */
  when(select: EntrySelector) { this.select = select; return this; }
  describe() { return { filtered: !!this.select }; }
  protected settings() { return this.describe(); }

  /** @internal The program owns the decision, independently of later edits. */
  pending() { return { backend: this.backend, select: this.select, calls: 0 }; }
}

export function onEntry(backend: Backend) { return new EntryPlan(backend); }
export type Deployment = Backend | EntryPlan;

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
