// app.ts — the workbench's page (adapted from IR Workbench's site-src/main.js): the header (the project picker, which
// was IRWB's preset picker, Compile, the target, Layout, the theme), the dock and its views, and the state they share:
// the open project, the last compile's summary, the outputs made since, the selection (a function, a step of its
// trace, a value, a source line). Compiling and everything about IR go through the adapter's worker; running goes
// through the front end's runners. A view rerenders on the events it lists (`on`).

import type { CompileSummary, CompilerAdapter, FnStep, IRSnapshot, LineageResult, OutputResult, RunProfile, TargetInfo } from '../adapter.ts';
import { track, usersOf } from '../compare.ts';
import { functionRange } from './listing.ts';
import { parseLoc } from './view-utils.ts';
import type { TrackStep } from '../compare.ts';
import type { CompileSpec, OpenProject, ProjectInfo, ProjectStore, RunSpec } from '../project.ts';
import { Revisions } from '../revisions.ts';
import { C, Dock, R, T } from './dock.ts';
import type { Layout, View } from './dock.ts';
import { $, esc, guarded, ms, report, store, targetOptions, toast } from './ui.ts';
import type { Terminal } from './terminal.ts';
import type { KV } from '../project.ts';

/** the compiler half, as the page reaches it (a worker) */
export type AdapterClient = Omit<CompilerAdapter, 'name' | 'targets'>;

export interface Connection {
  client: AdapterClient;
  targets: TargetInfo[];
  /** stop the worker (a compile in progress fails) */
  terminate(): void;
}

/** what a runner is given to run a program */
export interface RunContext {
  /** The artifact the runner requested, independent of the listing on screen. */
  output: OutputResult;
  spec: RunSpec;
  project: OpenProject;
  term: Terminal;
  /** an area above the terminal, for a canvas */
  screen: HTMLElement;
  /** a file the run configuration names as external (Doom's WAD): from storage, beside the page, or the user */
  external(name: string): Promise<Uint8Array>;
  log(text: string, bad?: boolean): void;
  /** hand a profile of the run to the Profile view (`what`: when and how it was taken) */
  setProfile(p: RunProfile, what: string): void;
}

export interface RunSession {
  stop(): void;
  /** ask a profiled program for its counters now (the Profile view's Snapshot); they arrive through setProfile */
  snapshot?(): void;
  /** resolves with the exit code (null: stopped) */
  done: Promise<number | null>;
}

export interface Runner {
  target: string;
  title: string;
  start(ctx: RunContext): RunSession | Promise<RunSession>;
}

export interface WorkbenchConfig {
  title: string;
  subtitle: string;
  /** start the compiler worker (again, after a cancelled compile) */
  connect(progress: (note: string) => void): Promise<Connection>;
  projects: ProjectStore;
  /** Some inputs have a smaller set of outputs, e.g. dynamically linked JS modules. */
  targetsFor?(project: OpenProject, targets: TargetInfo[]): TargetInfo[];
  /** storage for files the user gives the page (the WAD) */
  kv: KV;
  runners: Record<string, Runner>;
  /** Prefix for saved project, target and dock preferences. */
  namespace: string;
  examplePath: string;
  template(path: string): string;
  views(wb: Workbench): Record<string, View>;
  /** the settings of a compile, in a few words, for the header of a comparison (default: the optimizer) */
  settings?(spec: CompileSpec): string[];
  profiling?: boolean;
  /** Register the lab layout and the pass and allocation views. */
  experiment?: boolean;
  training?: boolean;
  syncPasses?(options: Record<string, unknown>, disabled: Set<string>): void;
  /** Markdown for the About view (licences, how it works) */
  about: string;
  /** the project opened first */
  initial: string;
  /** embedded copies of external files (workbench-full.html): name → bytes */
  embedded?: (name: string) => Promise<Uint8Array | null>;
  /** a label for the build (date, commit) */
  build: string;
}

export interface ConsoleEntry {
  at: number;
  kind: 'compile' | 'run' | 'error' | 'note';
  text: string;
}

/** the shared state */
export interface State {
  info: ProjectInfo[];
  project: OpenProject | null;
  captured: boolean;
  summary: CompileSummary | null;
  /** the compile's inputs by revision: `rev.stale` when they changed since the summary was compiled (an edit) */
  rev: Revisions;
  outputs: Map<string, OutputResult>;
  target: string;
  busy: string | null;
  fn: string | null;
  /** the step index (in steps(fn)) shown per function */
  step: Map<string, number>;
  diff: boolean;
  /** the step shown before this one, per the last change of step */
  came: { fn: string; step: number } | null;
  /** Each new compiler graph supersedes the previous run, even for identical source. */
  runId: number;
  /** The selected pass and the input boundary for its comparison. */
  boundary: { fn: string; occurrence: string; step: number; before: number; label: string } | null;
  /** Retain only this snapshot through recompilation. */
  baseline: { fn: string; snap: IRSnapshot; step: number; label: string; runId: number; settings: string[] } | null;
  /** the spec of the last compile, one-shot options included */
  compiled: CompileSpec | null;
  /** the value the reader follows: where it was picked. It stays while the steps change. */
  follow: { fn: string; snap: IRSnapshot; line: number } | null;
  /** the followed value in the IR shown now: its line and ref. null: nothing is followed, or it is not in this step */
  sel: { ir: string; fn: string; ref: string; line: number } | null;
  lineage: LineageResult | null;
  lineageError: string | null;
  /** the selected source position */
  loc: { file: string; line: number; col?: number } | null;
  /** the file the Source view shows, and the Editor's */
  file: string | null;
  edit: string | null;
  console: ConsoleEntry[];
  running: RunSession | null;
  /** the last profile a run handed over, with where it came from */
  profile: { data: RunProfile; what: string; at: number; project: string } | null;
}

/** the listing lines recorded for the followed value, and the one to show first: the value itself in the last IR */
export interface FollowedCode {
  lines: number[];
  main: number | undefined;
}

export class Workbench {
  declare cfg: WorkbenchConfig;
  declare S: State;
  declare dock: Dock;
  declare views: Record<string, View>;
  declare conn: Promise<Connection> | null;
  declare allTargets: TargetInfo[];
  get targets(): TargetInfo[] {
    if (this.S.captured) return this.allTargets.filter(t => this.S.outputs.has(t.id));
    const p = this.S.project;
    return p && this.cfg.targetsFor ? this.cfg.targetsFor(p, this.allTargets) : this.allTargets;
  }
  /** the stage each function was shown at, for the next compile: step numbers change, stages mostly do not */
  declare places: Map<string, string>;
  declare paths: { fn: string; line: number; snap: IRSnapshot; last: IRSnapshot; path: TrackStep[]; at: number } | null;
  declare owned: { path: TrackStep[]; output: OutputResult; code: FollowedCode } | null;
  declare outputWait: Map<string, Promise<OutputResult | null>>;
  declare compiling: { project: OpenProject; promise: Promise<CompileSummary | null> } | null;
  constructor(cfg: WorkbenchConfig, views: Record<string, View>, layouts: Record<string, Layout>) {
    this.cfg = cfg;
    this.views = views;
    this.conn = null;
    this.allTargets = [];
    this.outputWait = new Map();
    this.places = new Map();
    this.paths = null;
    this.owned = null;
    this.compiling = null;
    this.S = {
      info: [],
      project: null,
      captured: false,
      summary: null,
      rev: new Revisions(),
      outputs: new Map(),
      target: '',
      busy: null,
      fn: null,
      step: new Map(),
      diff: false,
      came: null,
      runId: 0,
      boundary: null,
      baseline: null,
      compiled: null,
      follow: null,
      sel: null,
      lineage: null,
      lineageError: null,
      loc: null,
      file: null,
      edit: null,
      console: [],
      running: null,
      profile: null,
    };
    this.dock = new Dock({ root: $('#dock'), views, layouts, initial: 'workbench', key: cfg.namespace + 'ctk-wb.layout.v1', onOpen: v => this.open(v), onUserChange: custom => store.set(cfg.namespace + 'ctk-wb.layout.custom', custom ? '1' : '0') });
  }

  // ---------- events ----------
  /** rerender the views listening to these events, and the header */
  emit(...events: string[]): void {
    if (events.includes('fn')) this.S.follow = null;
    if (events.some(e => e === 'step' || e === 'fn' || e === 'output')) {
      this.locate();
      events.push('select');
    }
    this.dock.refresh(events);
    this.renderBar();
  }
  open(view: string): void {
    this.dock.open(view);
    this.renderBar();
  }
  log(kind: ConsoleEntry['kind'], text: string): void {
    this.S.console.push({ at: Date.now(), kind, text });
    if (this.S.console.length > 500) this.S.console.shift();
    this.emit('console');
  }

  // ---------- the worker ----------
  connection(): Promise<Connection> {
    if (!this.conn) {
      this.conn = this.cfg.connect(note => this.busy(note));
      this.conn.then(
        c => {
          this.allTargets = c.targets;
          this.checkTarget();
          this.renderBar(); // the target menu fills as soon as the worker says what it can show
        },
        e => {
          this.conn = null;
          report(e);
        },
      );
    }
    return this.conn;
  }
  busy(note: string | null): void {
    this.S.busy = note;
    this.renderBar();
  }
  /** stop a compile in progress: the worker is stopped and started again */
  async cancel(): Promise<void> {
    const c = this.conn;
    this.conn = null;
    if (c) (await c).terminate();
    this.busy(null);
    this.setSummary(null);
    this.emit('compile', 'output', 'select');
    this.log('note', 'compile cancelled (the next compile will start a fresh worker)');
  }

  // ---------- projects ----------
  async refreshProjects(): Promise<void> {
    this.S.info = await this.cfg.projects.list();
    this.emit('projects');
  }
  async openProject(id: string, opts: { quiet?: boolean; layout?: boolean } = {}): Promise<void> {
    // the running program ends first: a profiled one takes up to 300 ms (its counters), and while it still counts as
    // running the Run view would keep its screen, bound to the old project
    const running = this.S.running;
    if (running) {
      running.stop();
      await running.done;
    }
    const p = await this.cfg.projects.open(id);
    const S = this.S;
    S.captured = false;
    S.project = p;
    S.target = store.get(this.cfg.namespace + 'wb.target') ?? p.spec.compile.target;
    this.checkTarget();
    S.baseline = null;
    S.diff = false;
    this.setSummary(null);
    this.places.clear();
    S.rev.reset();
    S.fn = p.spec.focus.fn ?? null;
    S.file = p.spec.focus.file ?? p.spec.compile.sources[0] ?? p.paths()[0] ?? null;
    S.edit = S.file;
    store.set(this.cfg.namespace + 'ctk-wb.project', id);
    try {
      if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
    } catch {
      /* sandboxed */
    }
    if (p.builtin && store.get(this.cfg.namespace + 'ctk-wb.layout.custom') !== '1') {
      if (opts.layout !== false) this.dock.applyLayout(p.spec.layout);
      if (p.spec.focus.view && !this.dock.narrow) this.open(p.spec.focus.view);
    }
    if (!opts.quiet) toast(`Opened ${p.spec.title}`);
    await this.refreshProjects();
    this.emit('project', 'files', 'compile', 'output', 'select');
  }

  /** Open an in-memory, read-only result. Leave stored projects and preferences untouched. */
  inspect(project: OpenProject, summary: CompileSummary, outputs: OutputResult[]): void {
    const S = this.S;
    if (S.running || this.compiling || this.outputWait.size) throw Error('Stop the run or finish compiling before opening a trace.');
    S.captured = true;
    S.project = project;
    S.target = project.spec.compile.target;
    S.fn = project.spec.focus.fn ?? Object.keys(summary.trace.functions)[0] ?? null;
    S.file = project.spec.compile.sources[0];
    S.edit = null;
    S.baseline = null;
    S.diff = false;
    S.rev.reset();
    this.setSummary(summary);
    this.places.clear();
    S.compiled = project.spec.compile;
    for (const output of outputs) S.outputs.set(output.target, output);
    this.emit('project', 'files', 'compile', 'output', 'select');
    this.open('ir');
    this.open('output');
  }

  // ---------- compiling ----------
  /** Invalidate every selection and pending request tied to the old compiler graph. */
  private setSummary(summary: CompileSummary | null): void {
    const S = this.S;
    this.keepPlaces();
    this.paths = null;
    this.owned = null;
    S.boundary = null;
    S.runId++;
    S.summary = summary;
    S.compiled = null;
    S.outputs.clear();
    this.outputWait.clear();
    S.came = null;
    S.follow = null;
    S.sel = null;
    S.lineage = null;
    S.lineageError = null;
    S.loc = null;
  }
  private checkTarget(): void {
    const targets = this.targets;
    if (targets.length && !targets.some(t => t.id === this.S.target)) this.S.target = targets[0].id;
  }
  /** One-shot options are applied to this compile only, never saved with the project. */
  compile(options?: Record<string, unknown>): Promise<CompileSummary | null> {
    const p = this.S.project;
    if (!p || this.S.captured) return Promise.resolve(null);
    if (this.compiling) {
      if (options) throw Error('Wait for compilation to finish first.');
      const current = this.compiling;
      return current.promise.then(sum => {
        if (this.S.project !== p) return null;
        if (current.project !== p || (sum && this.S.rev.stale)) return this.compile();
        return sum;
      });
    }
    const run = async (): Promise<CompileSummary | null> => {
      const S = this.S;
      this.busy('compiling: starting the compiler');
      this.checkTarget();
      const files = Object.fromEntries(p.files);
      const spec = p.spec.compile;
      const rev = S.rev.start();
      const connection = this.connection();
      try {
        const c = await connection;
        const used = options ? { ...spec, options: { ...spec.options, ...options } } : spec;
        const sum = await c.client.compile(files, used, note => this.busy(`compiling: ${note}`));
        if (this.S.project !== p || this.conn !== connection) return null;
        if (S.rev.now !== rev) return null;
        this.setSummary(sum);
        S.compiled = used;
        S.rev.done(rev);
        if (!S.fn || !Object.hasOwn(sum.trace.functions, S.fn)) S.fn = Object.keys(sum.trace.functions)[0] ?? null;
        const first = sum.diagnostics.find(d => d.severity === 'error');
        this.log(sum.ok ? 'compile' : 'error', sum.ok ? `${p.spec.title}: compiled in ${ms(sum.ms)} (${sum.stats.lines ?? 0} lines of the project, ${sum.functions.length} functions)` : `${p.spec.title}: ${first ? `${first.file ? `${first.file}:${first.line}:${first.col}: ` : ''}${first.message}` : 'failed'}`);
        if (!sum.ok && first?.file) {
          S.file = first.file;
          S.loc = { file: first.file, line: first.line ?? 1 };
        }
        this.emit('compile', 'output', 'select', 'files');
        return sum;
      } catch (e) {
        if (this.conn !== connection || this.S.project !== p || S.rev.now !== rev) return null;
        this.setSummary(null);
        this.emit('compile', 'output', 'select');
        this.log('error', `compile: ${(e as Error).message.split('\n')[0]}`);
        throw e;
      } finally {
        this.compiling = null;
        this.busy(null);
      }
    };
    this.compiling = { project: p, promise: run() };
    this.renderBar();
    return this.compiling.promise;
  }
  /** the open project's output for a target (compiling first if needed) */
  async output(target: string): Promise<OutputResult | null> {
    const S = this.S;
    const project = S.project;
    if (S.captured) return S.outputs.get(target) ?? null;
    if (this.compiling || !S.summary || S.rev.stale) {
      if (!(await this.compile())) return null;
      if (S.project !== project || S.rev.stale) return null;
    }
    if (!S.summary?.ok) return null;
    const have = S.outputs.get(target);
    if (have) return have;
    let wait = this.outputWait.get(target);
    if (!wait) {
      const sum = S.summary;
      wait = (async () => {
        try {
          const c = await this.connection();
          if (S.summary !== sum || this.compiling || S.rev.stale) return null;
          this.busy(`${target}: starting`);
          const o = await c.client.output(target, note => this.busy(note));
          if (S.summary !== sum || this.compiling || S.rev.stale) return null;
          S.outputs.set(target, o);
          // Run counters belong to the latest demand on this compiler session.
          if (o.graph) sum.graph = o.graph;
          this.log('compile', `${target}: output in ${ms(o.ms)}${o.binary ? `, ${o.binary.length.toLocaleString('en')} bytes` : ''}, ${o.text.split('\n').length.toLocaleString('en')} lines`);
          this.emit('output', 'select');
          return o;
        } catch (error) {
          if (S.summary !== sum || this.outputWait.get(target) !== wait) return null;
          throw error;
        } finally {
          if (this.outputWait.get(target) === wait) this.outputWait.delete(target);
          if (!this.outputWait.size && !this.compiling) this.busy(null);
        }
      })();
      this.outputWait.set(target, wait);
      this.renderBar();
    }
    return wait;
  }
  setTarget(target: string): void {
    if (!this.targets.some(t => t.id === target)) return;
    this.keepPlaces();
    this.S.boundary = null;
    this.S.target = target;
    this.S.came = null;
    if (!this.S.captured) store.set(this.cfg.namespace + 'wb.target', target);
    this.emit('output', 'select', 'target');
  }
  /** the steps of a traced function: the compile's, then the current target's backend, if made */
  steps(fn: string | null): FnStep[] {
    if (!fn || !this.S.summary) return [];
    const functions = this.S.summary.trace.functions;
    const backend = this.S.outputs.get(this.S.target)?.trace.functions;
    const front = Object.hasOwn(functions, fn) ? functions[fn] : [];
    const back = backend && Object.hasOwn(backend, fn) ? backend[fn] : [];
    return [...front, ...back];
  }
  /** remember the shown steps by name, before the steps change */
  private keepPlaces(): void {
    for (const fn of this.S.step.keys()) {
      const name = this.stepNames(fn)[this.stepIndex(fn)];
      if (name) this.places.set(fn, name);
    }
    this.S.step.clear();
  }
  /** the steps by name; a pass that ran again has its count */
  private stepNames(fn: string): string[] {
    const runs = new Map<string, number>();
    return this.steps(fn).map(s => {
      if (s.occurrence) return s.occurrence;
      const name = `${s.group}/${s.stage}`;
      const n = (runs.get(name) ?? 0) + 1;
      runs.set(name, n);
      return `${name}#${n}`;
    });
  }
  /** the step shown for a function (default: the stage shown before a recompile, else the last that changed it) */
  stepIndex(fn: string | null): number {
    const steps = this.steps(fn);
    if (!fn || !steps.length) return -1;
    const k = this.S.step.get(fn);
    if (k !== undefined && k < steps.length) return k;
    const place = this.places.get(fn);
    const kept = place === undefined ? -1 : this.stepNames(fn).indexOf(place);
    if (kept >= 0) return kept;
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i].ir) return i;
    return steps.length - 1;
  }
  /** the IR a step shows: its own, or the last before it that changed */
  snapshotAt(fn: string | null, k: number): { snap: IRSnapshot | null; at: number } {
    const steps = this.steps(fn);
    for (let i = Math.min(k, steps.length - 1); i >= 0; i--) {
      if (steps[i].removed) break;
      if (steps[i].ir) return { snap: steps[i].ir!, at: i };
    }
    return { snap: null, at: -1 };
  }
  /** the steps that changed a function, with their snapshots */
  changes(fn: string | null): { step: number; snap: IRSnapshot }[] {
    return this.steps(fn).flatMap((s, step) => (s.ir ? [{ step, snap: s.ir }] : []));
  }
  /** show a step, remembering the one it replaces */
  goTo(fn: string, step: number, boundary?: State['boundary']): void {
    this.S.boundary = boundary ?? null;
    const from = this.stepIndex(fn);
    if (from !== step) this.S.came = { fn, step: from };
    this.S.step.set(fn, step);
    this.emit('step');
  }
  pin(fn: string, snap: IRSnapshot, step: number, label: string): void {
    const spec = this.S.compiled;
    const settings = spec ? (this.cfg.settings?.(spec) ?? [`optimizer ${spec.optimize === false ? 'off' : 'on'}`]) : [];
    this.S.baseline = { fn, snap, step, label, runId: this.S.runId, settings };
  }
  /** the followed value through the steps of its function */
  path(): TrackStep[] | null {
    const f = this.S.follow;
    if (!f || f.fn !== this.S.fn) return null;
    const changes = this.changes(f.fn);
    const last = changes[changes.length - 1]?.snap;
    if (!last) return null;
    const p = this.paths;
    if (p && p.fn === f.fn && p.snap === f.snap && p.line === f.line && p.last === last) return p.path;
    // another target's output has its own copies of the snapshots, with the same identities
    let at = changes.findIndex(c => c.snap === f.snap);
    let line = f.line;
    const id = f.snap.lines[line].id;
    if (at < 0 && id !== undefined) {
      at = changes.findIndex(c => c.snap.lines.some(l => l.id === id));
      // a target with fewer steps (bytecode) has only an origin of it, the nearest first
      for (const from of at < 0 ? f.snap.lines[line].from ?? [] : [id]) {
        at = changes.findIndex(c => c.snap.lines.some(l => l.id === from));
        if (at < 0) continue;
        line = changes[at].snap.lines.findIndex(l => l.id === from);
        break;
      }
    }
    const path = at < 0 ? null : track(changes, at, line);
    this.paths = path && { fn: f.fn, snap: f.snap, line: f.line, last, path, at };
    return path;
  }
  /**
   * The listing lines recorded for the followed value in the current target, from the step it was picked at onward. An
   * origin from before that step may have other descendants. null: this listing records no values.
   */
  code(): FollowedCode | null {
    const f = this.S.follow;
    const o = this.S.outputs.get(this.S.target);
    if (!f || !o?.code || !Object.hasOwn(o.index, f.fn)) return null;
    const path = this.path();
    const changes = this.changes(f.fn);
    const last = changes[changes.length - 1]?.snap;
    if (!path || !last) return null;
    if (this.owned?.path === path && this.owned.output === o) return this.owned.code;
    const at = this.paths!.at;
    const ids = new Set<number>();
    path.forEach((p, i) => {
      const id = i >= at && p.line !== undefined ? changes[i].snap.lines[p.line].id : undefined;
      if (id !== undefined) ids.add(id);
    });
    const made = new Set(last.lines.filter(l => l.id !== undefined && (ids.has(l.id) || l.from?.some(x => ids.has(x)))).map(l => l.id!));
    const { start, end } = functionRange(o, f.fn)!;
    const lines: number[] = [];
    for (let i = start; i < end; i++) if (o.code[i]?.values?.some(v => made.has(v))) lines.push(i);
    const final = path[path.length - 1].line;
    const id = final === undefined ? undefined : last.lines[final].id;
    const main = lines.find(i => id !== undefined && o.code![i].values!.includes(id) && !o.code![i].part) ?? lines[0];
    this.owned = { path, output: o, code: { lines, main } };
    return this.owned.code;
  }
  /** Follow the value on a line of a snapshot. It need not be in the step shown. */
  follow(fn: string, snap: IRSnapshot, line: number): void {
    const S = this.S;
    S.follow = { fn, snap, line };
    S.step.set(fn, this.stepIndex(fn)); // output that arrives later must not move the reader
    const loc = parseLoc(snap.lines[line].loc ?? '');
    S.loc = loc && { file: loc.file, line: loc.line };
    this.locate();
    this.emit('select', 'loc');
  }
  /** Find the followed value in the step shown, and its lineage: the recorded one, else from the live graph. */
  private locate(): void {
    const S = this.S;
    const fn = S.fn;
    const { snap, at } = this.snapshotAt(fn, this.stepIndex(fn));
    const line = this.path()?.find(p => p.step === at)?.line;
    const value = line === undefined ? undefined : snap?.lines[line];
    const same = S.sel && value && S.sel.fn === fn && S.sel.ir === snap!.ir && S.sel.ref === value.ref && S.sel.line === line && (!value.lineage || value.lineage === S.lineage);
    if (same && (S.lineage || S.lineageError)) return;
    S.lineage = S.lineageError = null;
    if (!fn || !snap || !value?.ref) return void (S.sel = null);
    const selection = (S.sel = { ir: snap.ir, fn, ref: value.ref, line: line! });
    S.lineage = value.lineage ?? null;
    if (S.lineage) return;
    if (S.captured) return void (S.lineageError = 'No recorded lineage for this value.');
    void (async () => {
      try {
        const c = await this.connection();
        const result = await c.client.lineage(snap.ir, fn, value.ref!);
        if (S.sel !== selection) return;
        S.lineage = result;
      } catch (e) {
        if (S.sel !== selection) return;
        S.lineageError = (e as Error).message.split('\n')[0];
      }
      this.dock.refresh(['lineage']);
    })();
  }
  /** Follow a value of the step shown by its ref. `jump` and `ret` name no value: the one that uses the selection. */
  select(ref: string): void {
    const S = this.S;
    const fn = S.fn;
    const { snap } = this.snapshotAt(fn, this.stepIndex(fn));
    if (!fn || !snap) return;
    const users = S.sel && !ref.startsWith('%') ? usersOf(snap, S.sel.ref) : [];
    const line = users.find(i => snap.lines[i].ref === ref) ?? snap.lines.findIndex(l => l.ref === ref);
    if (line >= 0) this.follow(fn, snap, line);
  }

  // ---------- external files (the WAD) ----------
  async external(name: string, about: string, ask: (name: string, about: string) => Promise<Uint8Array>): Promise<Uint8Array> {
    const key = `external:${name}`;
    const kept = (await this.cfg.kv.get(key)) as Uint8Array | undefined;
    if (kept) return kept;
    const embedded = await this.cfg.embedded?.(name);
    if (embedded) return embedded;
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try {
        const r = await fetch(name);
        if (r.ok) {
          const b = new Uint8Array(await r.arrayBuffer());
          await this.cfg.kv.set(key, b);
          this.log('note', `${name}: ${b.length.toLocaleString('en')} bytes from beside the page, kept in this browser`);
          return b;
        }
      } catch {
        /* not there: ask */
      }
    }
    const b = await ask(name, about);
    await this.cfg.kv.set(key, b);
    this.log('note', `${name}: ${b.length.toLocaleString('en')} bytes, kept in this browser`);
    return b;
  }

  // ---------- the header ----------
  renderBar(): void {
    const p = this.S.project;
    const info = p ? this.S.info.find(x => x.id === p.id) : undefined;
    $('#projBtn .ptitle').textContent = p ? p.spec.title : 'Pick a project';
    $('#projBtn .pcode').textContent = info ? (info.mine ? 'yours' : info.group) : '';
    const pill = $('#statusPill');
    const S = this.S;
    const sum = S.summary;
    if (S.busy) {
      pill.innerHTML = `<b>…</b><span>${esc(S.busy)}</span>`;
      pill.className = 'pill busy';
    } else if (!sum) {
      pill.innerHTML = '<b>—</b><span>not compiled</span>';
      pill.className = 'pill';
    } else if (!sum.ok) {
      const e = sum.diagnostics.find(d => d.severity === 'error');
      pill.innerHTML = `<b>error</b><span>${esc(e ? `${e.file ? `${e.file}:${e.line} ` : ''}${e.message.split('\n')[0]}` : '')}</span>`;
      pill.className = 'pill bad';
    } else {
      pill.innerHTML = `<b>${ms(sum.ms)}</b><span>${sum.functions.length} functions${S.rev.stale ? ' · edited since' : ''}</span>`;
      pill.className = 'pill' + (S.rev.stale ? ' stale' : '');
    }
    if (this.cfg.experiment) $('#labBtn').hidden = !this.targets.some(t => t.inspect) && !S.outputs.get(S.target)?.experiment;
    ($('#compileBtn') as HTMLButtonElement).disabled = S.captured || !p || !!this.compiling;
    $('#cancelBtn').hidden = !this.compiling && !this.outputWait.size;
    const sel = $('#targetSel') as HTMLSelectElement;
    const opts = targetOptions([...sel.options].map(o => o.value), this.targets);
    if (opts !== null) sel.innerHTML = opts;
    sel.disabled = !this.targets.length;
    if (this.targets.length) sel.value = S.target;
  }
  projectMenu(): void {
    const menu = $('#projMenu');
    if (!menu.hidden) {
      menu.hidden = true;
      return;
    }
    const groups = new Map<string, ProjectInfo[]>();
    for (const x of this.S.info) {
      const g = x.mine ? 'Yours' : x.group;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(x);
    }
    const cur = this.S.project?.id;
    menu.innerHTML = [...groups]
      .map(([g, list]) => `<div class="grp">${esc(g)}</div>` + list.map(x => `<button data-project="${esc(x.id)}" class="${x.id === cur ? 'on' : ''}"><span class="t">${esc(x.title)}${x.edited ? ' <em>edited</em>' : ''}</span><small>${esc(x.about)}</small></button>`).join(''))
      .join('');
    menu.hidden = false;
  }

  // ---------- boot ----------
  async boot(): Promise<void> {
    const theme = store.get('wb.theme') ?? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    $('#themeTog').classList.toggle('on', theme === 'dark');
    $('#themeTog').addEventListener('click', () => {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = t;
      store.set('wb.theme', t);
      $('#themeTog').classList.toggle('on', t === 'dark');
      this.emit('theme');
    });
    $('#projBtn').addEventListener('click', e => {
      e.stopPropagation();
      this.projectMenu();
    });
    $('#projMenu').addEventListener(
      'click',
      guarded(async (e: Event) => {
        const b = (e.target as Element).closest<HTMLElement>('[data-project]');
        if (b) {
          $('#projMenu').hidden = true;
          await this.openProject(b.dataset.project!);
        }
      }),
    );
    document.addEventListener('click', e => {
      if (!(e.target as Element).closest('.proj')) $('#projMenu').hidden = true;
    });
    const compile = () => {
      const pending = this.compile();
      if (!this.S.captured && this.targets.find(t => t.id === this.S.target)?.inspect) this.open('output');
      return pending;
    };
    $('#compileBtn').addEventListener('click', guarded(compile));
    $('#cancelBtn').addEventListener('click', guarded(() => this.cancel()));
    if (this.cfg.experiment) $('#labBtn').addEventListener('click', guarded(async () => {
      if (!this.targets.some(t => t.inspect && t.id === this.S.target)) {
        const target = this.targets.find(t => t.inspect);
        if (target) this.setTarget(target.id);
      }
      this.dock.applyLayout('lab');
      if (!this.S.captured && !this.S.summary && !this.compiling) await this.compile();
    }));
    $('#layoutBtn').addEventListener('click', e => {
      e.stopPropagation();
      this.dock.layoutMenu($('#layoutBtn'));
    });
    $('#targetSel').addEventListener(
      'change',
      guarded(() => {
        this.setTarget(($('#targetSel') as HTMLSelectElement).value);
        this.open('output');
      }),
    );
    document.addEventListener('keydown', e => {
      // back to the listing from what it opened
      if (e.key === 'Escape' && !e.defaultPrevented && ['lineage', 'source', 'output', 'cfg'].includes(this.dock.focused() ?? '')) this.dock.focus('ir');
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        guarded(compile)();
      }
    });
    document.addEventListener('click', e => {
      const link = (e.target as Element).closest<HTMLElement>('[data-link]');
      if (!link) return;
      e.preventDefault();
      const [kind, ...rest] = link.dataset.link!.split(':');
      const arg = rest.join(':');
      if (kind === 'project') guarded(() => this.openProject(arg))();
      else if (kind === 'view') this.open(arg);
      else if (kind === 'file') {
        this.S.file = arg;
        this.open('source');
        this.emit('source');
      }
    });
    $('#buildInfo').textContent = this.cfg.build;
    window.addEventListener('resize', () => {
      if ((window.innerWidth < 760) !== this.dock.narrow) this.dock.build();
    });
    this.dock.build();
    void this.connection();
    await this.refreshProjects();
    const fromHash = decodeURIComponent(location.hash.slice(1));
    const last = store.get(this.cfg.namespace + 'ctk-wb.project');
    const ids = new Set(this.S.info.map(x => x.id));
    await this.openProject(ids.has(fromHash) ? fromHash : last && ids.has(last) ? last : this.cfg.initial, { quiet: true, layout: false });
  }
}

/** the header and the dock's places, which the page's body holds */
export function shellHtml(title: string, subtitle: string, experiment = false): string {
  return `<div id="app">
  <header class="bar">
    <div class="brand">${esc(title)} <i>${esc(subtitle)}</i></div>
    <div class="proj"><button class="projbtn" id="projBtn" aria-haspopup="true"><span class="pcode"></span><span class="ptitle">Loading</span><span class="caret">▾</span></button><div class="menu presets" id="projMenu" hidden></div></div>
    <span class="pill" id="statusPill"><b>—</b><span>starting</span></span>
    <div class="runctl"><button class="btn primary" id="compileBtn" title="Compile the project (Ctrl+Enter)">Compile</button><button class="btn" id="cancelBtn" hidden title="Stop the compile">Cancel</button><select id="targetSel" class="tsel" title="The target the Output and IR views show (known once the compiler has started)" disabled><option value="">target</option></select></div>
    <span class="sp"></span>
    <span class="buildinfo" id="buildInfo"></span>
    ${experiment ? '<button class="btn" id="labBtn" title="Compare pass edits and inspect allocations" hidden>Lab</button>' : ''}
    <button class="btn" id="layoutBtn" title="Layouts: drag tabs to make your own">Layout ▾</button>
    <button class="tog" id="themeTog" title="Dark theme">Dark</button>
  </header>
  <main class="dock" id="dock"></main>
  <div class="toasts" id="toasts"></div>
</div>`;
}

/** the dock's layouts (the dock's own presets; a project names one) */
export const LAYOUTS: Record<string, Layout> = {
  workbench: {
    title: 'Workbench',
    about: 'projects and files left, source and IR over passes and output, lineage and run right',
    make: () =>
      R([
        T(['projects', 'files', 'settings'], 17),
        C([T(['source', 'editor', 'ir', 'cfg'], 56), T(['passes', 'output', 'console'], 44)], 53),
        T(['lineage', 'run', 'profile', 'about'], 30),
      ]),
  },
  run: {
    title: 'Run',
    about: 'the program running wide, with its source and IR beside it',
    make: () => R([C([T(['run'], 65), T(['profile', 'console', 'passes'], 35)], 50), C([T(['source', 'ir', 'cfg', 'editor'], 60), T(['output', 'lineage', 'projects', 'files', 'settings', 'about'], 40)], 50)]),
  },
  compiler: {
    title: 'Compiler',
    about: 'source, IR, graph and machine code side by side',
    make: () =>
      R([
        C([T(['source', 'files', 'projects', 'editor'], 55), T(['passes', 'settings'], 45)], 33),
        C([T(['ir'], 60), T(['cfg', 'lineage'], 40)], 34),
        C([T(['output'], 65), T(['run', 'console', 'about'], 35)], 33),
      ]),
  },
};
