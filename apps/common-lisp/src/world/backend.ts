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
  /** Only a unit installed without a deployment is known to stay in bytecode. */
  resolve(name: Word): { target: Word; id: number; core: CoreProgram; program: Bytecode; bytecodeOnly: boolean } | undefined;
  /** Test a known Lisp closure, or the installed primitive when omitted. */
  matches(name: Word, current: Word, expected?: Word): boolean;
  // Runtime capabilities are absent when compiling offline.
  /** Current dynamic or global value. Unbound cells and deferred constants
   * return undefined without forcing user-visible work. */
  binding?(name: Word): Word | undefined;
  /** A verified non-reentrant service, including its allocation behavior on failure. */
  service?(target: Word): { allocates: boolean; invoke(args: Word[]): Word[] } | undefined;
  /** Borrow the live unobserved entry for an evaluated Lisp closure. */
  entry?(target: Word): { id: number; executable: Executable } | undefined;
}

export interface Backend {
  compile<N extends FormStages>(graph: FormGraph<N>, world: World, linkage: Linkage): Executable | undefined;
}

/** A group owns a single linked image. Each program gets its own local
 * indices and independently releasable handle. */
export interface GroupBackend extends Backend {
  compileGroup<N extends FormStages>(graphs: readonly FormGraph<N>[], world: World, linkage: Linkage): readonly Executable[];
}

export interface ProgramSource extends Readonly<Span> {
  /** Qualified saved-pool identity, available only on a feedback image restore. */
  readonly program?: string;
}

/** @internal Ordinal is the insertion position in the verified saved-pool map. */
export function programKey(image: string, ordinal: number) { return image + ':' + ordinal; }

type Group = string | number;
type InstallTarget = GroupBackend | ((unit: ProgramSource) => GroupBackend);

/** Select programs on installation. Only an image offers multiple programs
 * at once. A source initializer must remain observable in source order. */
export class InstallPlan extends Documented<{ filtered: boolean; grouped: boolean; dynamic: boolean }> implements Backend {
  private readonly backend: InstallTarget;
  private select?: (unit: ProgramSource) => boolean;
  private key?: (unit: ProgramSource) => Group;

  constructor(backend: InstallTarget) {
    super();
    this.backend = backend;
    this.doc(({ params }) => ({ summary: 'Compile ' + (params.filtered ? 'selected' : 'all') +
      ' programs at installation' + (params.dynamic ? ', selecting a backend per accepted program' : '')
      + (params.grouped ? ', grouping restored programs by backend and key.' : '.') }));
  }

  when(select: (unit: ProgramSource) => boolean) { this.select = select; return this; }
  groupBy(key: (unit: ProgramSource) => Group) { this.key = key; return this; }
  describe() { return { filtered: !!this.select, grouped: !!this.key, dynamic: typeof this.backend === 'function' }; }
  protected settings() { return this.describe(); }

  compile<N extends FormStages>(graph: FormGraph<N>, world: World, linkage: Linkage) {
    const { select, backend } = this;
    if (!select && typeof backend !== 'function') return backend.compile(graph, world, linkage);
    const source = { ...graph.get('core').lambdas[0].body.span };
    if (select && !select(source)) return;
    const target = typeof backend === 'function' ? backend(source) : backend;
    return target.compile(graph, world, linkage);
  }

  /** @internal Each returned group is immediately adopted by the machine. */
  install<N extends FormStages>(pools: ReadonlyMap<Word, FormGraph<N>>, world: World, linkage: Linkage,
      adopt: (owners: readonly Word[], targets: readonly Executable[]) => void, identity?: string) {
    const { select, key, backend } = this;
    // A backend owns its compiler settings, linker and observer. Its label
    // space is private, but all groups compile in first-acceptance order.
    const groups: { target: GroupBackend; owners: Word[] }[] = [];
    const byTarget = new Map<GroupBackend, Map<Group, Word[]>>();
    let ordinal = 0;
    for (const [pool, graph] of pools) {
      const program = identity === undefined ? undefined : programKey(identity, ordinal++);
      const source = { ...graph.get('core').lambdas[0].body.span, program };
      if (select && !select(source)) continue;
      const target = typeof backend === 'function' ? backend(source) : backend;
      if (!key) { groups.push({ target, owners: [pool] }); continue; }
      const label = key(source);
      let labels = byTarget.get(target);
      if (!labels) byTarget.set(target, labels = new Map());
      let owners = labels.get(label);
      if (!owners) {
        labels.set(label, owners = []);
        groups.push({ target, owners });
      }
      owners.push(pool);
    }
    for (const { target, owners } of groups) {
      const targets = target.compileGroup(owners.map(pool => pools.get(pool)!), world, linkage);
      if (targets.length !== owners.length) {
        for (const target of targets) target.close();
        throw Error('expected one executable per program in a group');
      }
      adopt(owners, targets);
    }
  }
}

export function onInstall(backend: InstallTarget) { return new InstallPlan(backend); }

/** One offer to compile a program. Index zero runs its initializer. */
export interface ProgramEntry extends ProgramSource {
  readonly id: number;
  /** Entry count for this program pool, across all its lambdas. */
  readonly calls: number;
}

export type EntrySelector = (entry: ProgramEntry) => boolean;
type EntryTarget = Backend | ((entry: ProgramEntry) => Backend);

/** Schedule a backend on the first accepted call to each installed program. */
export class EntryPlan extends Documented<{ filtered: boolean; dynamic: boolean }> {
  private readonly backend: EntryTarget;
  private select?: EntrySelector;

  constructor(backend: EntryTarget) {
    super();
    this.backend = backend;
    this.doc(({ params }) => ({ summary: (params.dynamic ? 'Select a backend and compile' : 'Compile') +
      (params.filtered ? ' on the first entry accepted by the selector.' : ' on the first entry.') }));
  }

  /** Replace the predicate for future installations. A declined call uses bytecode. */
  when(select: EntrySelector) { this.select = select; return this; }
  describe() { return { filtered: !!this.select, dynamic: typeof this.backend === 'function' }; }
  protected settings() { return this.describe(); }

  /** @internal The program owns the decision, independently of later edits. */
  pending(program?: string) { return { backend: this.backend, select: this.select, calls: 0, program }; }
}

export function onEntry(backend: EntryTarget) { return new EntryPlan(backend); }
export type Deployment = Backend | EntryPlan;

/** The machine owns this state even while a generated region runs. */
export interface Activation {
  readonly pc: number;
  readonly args: ReadonlyMap<number, Word>;
  readonly slots: Map<number, Word>;
  readonly locals: number[];
  readonly stack: Word[][];
}

/** State published by a generated call chain. A suspended caller has
 * consumed its callee and arguments and is waiting for the result packet.
 * The innermost activation still owns all operands of its next operation. */
export interface SuspendedFrame {
  /** The outermost activation is already owned by the machine. */
  readonly target?: Word;
  readonly pc: number;
  readonly args: Word[];
  readonly slots: Map<number, Word>;
  readonly stack: Word[][];
  readonly controls: readonly { start: number; depth: number; locals: number }[];
}

/** A compact invocation can span several windows. Its last operation is
 * pending unless an admitted service has already produced a packet or fault. */
export interface Suspension {
  frames: readonly SuspendedFrame[];
  calls: number;
  peak: number;
  full: boolean;
  services: number;
  peers: number;
  redirects: number;
  invocations: number;
  scans: number;
  completed?: { values: Word[] } | { fault: unknown };
}

/** One completed region. Word counts include Lisp values in both
 * directions, not raw metadata. */
export interface Request {
  readonly chain?: Suspension;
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
