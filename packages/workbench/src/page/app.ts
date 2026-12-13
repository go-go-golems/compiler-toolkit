// app.ts — the workbench's page (adapted from IR Workbench's site-src/main.js): the header (the project picker, which
// was IRWB's preset picker, Compile, the target, Layout, the theme), the dock and its views, and the state they share:
// the open project, the last compile's summary, the outputs made since, the selection (a function, a step of its
// trace, a value, a source line). Compiling and everything about IR go through the adapter's worker; running goes
// through the front end's runners. A view rerenders on the events it lists (`on`).

import type { CompileSummary, CompilerAdapter, FnStep, IRSnapshot, LineageResult, OutputResult, RunProfile, TargetInfo } from '../adapter.ts';
import type { OpenProject, ProjectInfo, ProjectStore, RunSpec } from '../project.ts';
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
  profiling?: boolean;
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
  /** Only the pinned snapshot survives recompilation. */
  baseline: IRSnapshot | null;
  /** the selected value */
  sel: { ir: string; fn: string; ref: string } | null;
  lineage: LineageResult | null;
  lineageError: string | null;
  /** the selected source position */
  loc: { file: string; line: number } | null;
  /** the file the Source view shows, and the Editor's */
  file: string | null;
  edit: string | null;
  console: ConsoleEntry[];
  running: RunSession | null;
  /** the last profile a run handed over, with where it came from */
  profile: { data: RunProfile; what: string; at: number; project: string } | null;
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
  declare outputWait: Map<string, Promise<OutputResult | null>>;
  declare compiling: { project: OpenProject; promise: Promise<CompileSummary | null> } | null;
  constructor(cfg: WorkbenchConfig, views: Record<string, View>, layouts: Record<string, Layout>) {
    this.cfg = cfg;
    this.views = views;
    this.conn = null;
    this.allTargets = [];
    this.outputWait = new Map();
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
      baseline: null,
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
    if (events.includes('step') || events.includes('fn')) {
      this.S.sel = this.S.lineage = this.S.lineageError = null;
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
    for (const output of outputs) S.outputs.set(output.target, output);
    this.emit('project', 'files', 'compile', 'output', 'select');
    this.open('ir');
    this.open('output');
  }

  // ---------- compiling ----------
  /** Invalidate every selection and pending request tied to the old compiler graph. */
  private setSummary(summary: CompileSummary | null): void {
    const S = this.S;
    S.summary = summary;
    S.outputs.clear();
    this.outputWait.clear();
    S.step.clear();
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
        const sum = await c.client.compile(files, options ? { ...spec, options: { ...spec.options, ...options } } : spec, note => this.busy(`compiling: ${note}`));
        if (this.S.project !== p || this.conn !== connection) return null;
        this.setSummary(sum);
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
        if (this.conn !== connection || this.S.project !== p) return null;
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
        const c = await this.connection();
        this.busy(`${target}: starting`);
        try {
          const o = await c.client.output(target, note => this.busy(note));
          if (S.summary !== sum || S.rev.stale) return null;
          S.outputs.set(target, o);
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
    this.S.target = target;
    this.S.step.clear();
    this.S.sel = this.S.lineage = this.S.lineageError = null;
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
  /** the step shown for a function (default: the last that changed it) */
  stepIndex(fn: string | null): number {
    const steps = this.steps(fn);
    if (!fn || !steps.length) return -1;
    const k = this.S.step.get(fn);
    if (k !== undefined && k < steps.length) return k;
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i].ir) return i;
    return steps.length - 1;
  }
  /** the IR a step shows: its own, or the last before it that changed */
  snapshotAt(fn: string | null, k: number): { snap: IRSnapshot | null; at: number } {
    const steps = this.steps(fn);
    for (let i = Math.min(k, steps.length - 1); i >= 0; i--) if (steps[i].ir) return { snap: steps[i].ir!, at: i };
    return { snap: null, at: -1 };
  }
  /** Prefer the recorded value at this step. Other adapters can query the live graph. */
  async select(ir: string, fn: string, ref: string): Promise<void> {
    const S = this.S;
    const selection = { ir, fn, ref };
    S.sel = selection;
    const { snap } = this.snapshotAt(fn, this.stepIndex(fn));
    S.lineage = snap?.ir === ir ? snap.lines.find(l => l.ref === ref)?.lineage ?? null : null;
    S.lineageError = S.captured && !S.lineage ? 'No recorded lineage for this value.' : null;
    this.emit('select');
    if (S.lineage || S.captured) return;
    try {
      const c = await this.connection();
      const result = await c.client.lineage(ir, fn, ref);
      if (S.sel !== selection) return;
      S.lineage = result;
    } catch (e) {
      if (S.sel !== selection) return;
      S.lineageError = (e as Error).message.split('\n')[0];
    }
    this.emit('select');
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
export function shellHtml(title: string, subtitle: string): string {
  return `<div id="app">
  <header class="bar">
    <div class="brand">${esc(title)} <i>${esc(subtitle)}</i></div>
    <div class="proj"><button class="projbtn" id="projBtn" aria-haspopup="true"><span class="pcode"></span><span class="ptitle">Loading</span><span class="caret">▾</span></button><div class="menu presets" id="projMenu" hidden></div></div>
    <span class="pill" id="statusPill"><b>—</b><span>starting</span></span>
    <div class="runctl"><button class="btn primary" id="compileBtn" title="Compile the project (Ctrl+Enter)">Compile</button><button class="btn" id="cancelBtn" hidden title="Stop the compile">Cancel</button><select id="targetSel" class="tsel" title="The target the Output and IR views show (known once the compiler has started)" disabled><option value="">target</option></select></div>
    <span class="sp"></span>
    <span class="buildinfo" id="buildInfo"></span>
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
