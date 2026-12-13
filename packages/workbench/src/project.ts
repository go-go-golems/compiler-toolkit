// project.ts — projects: what the workbench compiles. IR Workbench's "presets" (the header's picker) become projects:
// source files, how to compile them, how to run the result, and the layout to show them in. Built-in projects come with
// the page (their files possibly in a compressed blob, loaded when the project opens); the user's projects, and the
// user's edits to built-in ones, are kept in the browser (IndexedDB) as an overlay: a record of the files changed
// (null: deleted) and the fields set, over a base project. Reset drops the overlay. Node-free; the storage is a KV.

/** how a project is compiled (the adapter reads `options` for what is its own) */
export interface CompileSpec {
  /** the translation units, in order (project paths) */
  sources: string[];
  /** the include directories (project paths) */
  include?: string[];
  defines?: Record<string, string>;
  /** the target whose output the views open on (one of the adapter's targets) */
  target: string;
  /** the optimizer on (default) or off */
  optimize?: boolean;
  /** the functions whose IR is kept after every pass; ['*'] for all (small programs only) */
  trace: string[];
  /** the front end's own options (ctk-c: wrapv, wrapvPointer, stackSize, hosted) */
  options: Record<string, unknown>;
  /** runtime profiling: counters the compiler adds to the program ('calls', 'blocks', 'time'; '' or absent: none),
   *  read by the runners into the Profile view */
  profile?: string;
}

/** how the compiled program is run (`kind` names one of the adapter's runners) */
export interface RunSpec {
  kind: string;
  /** argv after the program's name */
  args: string[];
  /** stdin's bytes, as text */
  stdin: string;
  /** project files the program finds in its file system, by the name it opens them as */
  files: Record<string, string>;
  /** files the page asks the user for (a WAD), by the name the program opens them as, with what they are */
  external: Record<string, string>;
}

/** a project as the list shows it */
export interface ProjectInfo {
  id: string;
  title: string;
  about: string;
  group: string;
  /** a built-in project (edits to it are an overlay) */
  builtin: boolean;
  /** the user's own project */
  mine: boolean;
  /** a built-in project with edits kept in this browser */
  edited: boolean;
  /** licences of what the project ships */
  licence: string;
}

export interface ProjectSpec {
  id: string;
  title: string;
  about: string;
  group: string;
  licence: string;
  compile: CompileSpec;
  run: RunSpec;
  /** the dock layout it opens in (a name of the shell's layouts) */
  layout: string;
  /** Initial file, function and optional dock tab for a built-in project. */
  focus: { file?: string; fn?: string; view?: string };
}

/** a built-in project: its spec, and its files (perhaps loaded from a compressed blob) */
export interface BuiltinProject {
  spec: ProjectSpec;
  /** the number of files and their size, for the list */
  size: { files: number; bytes: number };
  files(): Promise<Record<string, string>>;
}

/** what the browser keeps for a project: over a built-in base (or none), the changed files and fields */
export interface ProjectRecord {
  id: string;
  /** the built-in project it starts from, or null for a project made from nothing */
  base: string | null;
  /** spec fields set here (title, compile, run, …) */
  spec: Partial<Omit<ProjectSpec, 'id'>>;
  /** files written here (text) or deleted (null) */
  files: Record<string, string | null>;
}

/** a key-value store (IndexedDB in the page, a Map in tests) */
export interface KV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export function memoryKV(): KV {
  const m = new Map<string, unknown>();
  return {
    get: async k => (m.has(k) ? structuredClone(m.get(k)) : undefined),
    set: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async k => void m.delete(k),
    keys: async () => [...m.keys()],
  };
}

const PREFIX = 'project:';

/** an open project: its spec and files with the overlay applied; writes go to the overlay */
export class OpenProject {
  declare spec: ProjectSpec;
  declare files: Map<string, string>;
  declare builtin: boolean;
  declare record: ProjectRecord;
  declare _store: ProjectStore;
  constructor(store: ProjectStore, spec: ProjectSpec, files: Map<string, string>, builtin: boolean, record: ProjectRecord) {
    this._store = store;
    this.spec = spec;
    this.files = files;
    this.builtin = builtin;
    this.record = record;
  }
  get id(): string {
    return this.spec.id;
  }
  /** the paths, sorted */
  paths(): string[] {
    return [...this.files.keys()].sort();
  }
  read(path: string): string | undefined {
    return this.files.get(path);
  }
  /** whether a file differs from the base project's */
  edited(path: string): boolean {
    return Object.hasOwn(this.record.files, path);
  }
  async write(path: string, text: string): Promise<void> {
    path = cleanPath(path);
    this.files.set(path, text);
    this.record.files[path] = text;
    await this._store._save(this.record);
  }
  async remove(path: string): Promise<void> {
    this.files.delete(path);
    this.record.files[path] = null;
    await this._store._save(this.record);
  }
  /** set spec fields (compile options, run configuration, title): kept in the overlay */
  async update(fields: Partial<Omit<ProjectSpec, 'id'>>): Promise<void> {
    Object.assign(this.spec, fields);
    Object.assign(this.record.spec, fields);
    await this._store._save(this.record);
  }
}

/** a path in a project: relative, '/'-separated, no '.' or '..' */
export function cleanPath(path: string): string {
  const parts = path.split('/').filter(p => p && p !== '.');
  if (!parts.length || parts.includes('..')) throw new Error(`not a project path: ${JSON.stringify(path)}`);
  return parts.join('/');
}

export class ProjectStore {
  declare builtins: Map<string, BuiltinProject>;
  declare kv: KV;
  declare _records: Map<string, ProjectRecord> | null;
  declare blank: (id: string) => ProjectSpec;
  constructor(builtins: BuiltinProject[], kv: KV, blank = emptySpec) {
    this.blank = blank;
    this.builtins = new Map(builtins.map(b => [b.spec.id, b]));
    this.kv = kv;
    this._records = null;
  }
  async _load(): Promise<Map<string, ProjectRecord>> {
    if (!this._records) {
      const m = new Map<string, ProjectRecord>();
      for (const k of await this.kv.keys()) if (k.startsWith(PREFIX)) m.set(k.slice(PREFIX.length), (await this.kv.get(k)) as ProjectRecord);
      this._records = m;
    }
    return this._records;
  }
  async _save(r: ProjectRecord): Promise<void> {
    (await this._load()).set(r.id, r);
    await this.kv.set(PREFIX + r.id, r);
  }
  /** every project: the built-in ones first, then the user's */
  async list(): Promise<ProjectInfo[]> {
    const recs = await this._load();
    const out: ProjectInfo[] = [];
    for (const b of this.builtins.values()) {
      const r = recs.get(b.spec.id);
      const s = { ...b.spec, ...r?.spec };
      out.push({ id: s.id, title: s.title, about: s.about, group: s.group, licence: s.licence, builtin: true, mine: false, edited: !!r });
    }
    for (const r of recs.values()) {
      if (this.builtins.has(r.id)) continue;
      const s = this._spec(r);
      out.push({ id: r.id, title: s.title, about: s.about, group: 'Yours', licence: s.licence, builtin: false, mine: true, edited: false });
    }
    return out;
  }
  _spec(r: ProjectRecord): ProjectSpec {
    const base = r.base ? this.builtins.get(r.base)?.spec : undefined;
    return structuredCopy({ ...(base ?? this.blank(r.id)), ...r.spec, id: r.id });
  }
  async open(id: string): Promise<OpenProject> {
    const recs = await this._load();
    const b = this.builtins.get(id);
    const rec = recs.get(id) ?? (b ? { id, base: id, spec: {}, files: {} } : null);
    if (!rec) throw new Error(`no project ${JSON.stringify(id)}`);
    const base = rec.base ? this.builtins.get(rec.base) : undefined;
    if (rec.base && !base) throw new Error(`project ${id}: its base ${rec.base} is not in this build`);
    const files = new Map(Object.entries(base ? await base.files() : {}));
    for (const [p, t] of Object.entries(rec.files)) {
      if (t === null) files.delete(p);
      else files.set(p, t);
    }
    return new OpenProject(this, this._spec(rec), files, !!b, structuredCopy(rec));
  }
  /** a new project of the user's: empty, or a copy of `from` (its overlay too) */
  async create(id: string, opts: { title?: string; from?: string } = {}): Promise<string> {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`a project id is lowercase letters, digits and dashes: ${JSON.stringify(id)}`);
    const recs = await this._load();
    if (this.builtins.has(id) || recs.has(id)) throw new Error(`project ${id} exists`);
    let rec: ProjectRecord = { id, base: null, spec: { title: opts.title ?? id }, files: {} };
    if (opts.from) {
      const src = await this.open(opts.from);
      const base = src.record.base;
      rec = { id, base, spec: { ...src.record.spec, title: opts.title ?? `${src.spec.title} (copy)` }, files: { ...src.record.files } };
    }
    await this._save(rec);
    return id;
  }
  /** a built-in project: drop its overlay (the original back); a user's project: delete it */
  async reset(id: string): Promise<void> {
    (await this._load()).delete(id);
    await this.kv.delete(PREFIX + id);
  }
}

export function emptySpec(id: string): ProjectSpec {
  return {
    id,
    title: id,
    about: '',
    group: 'Yours',
    licence: '',
    compile: { sources: [], target: '', trace: ['*'], options: {} },
    run: { kind: '', args: [], stdin: '', files: {}, external: {} },
    layout: 'workbench',
    focus: {},
  };
}

const structuredCopy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
