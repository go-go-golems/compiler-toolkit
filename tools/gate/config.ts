// config.ts — a repository's configuration of the gate, as its .gate.d/ scripts declare it (docs/config-api.md,
// docs/user-guide.md §2; CTK-029 design-doc/02 §3). Each script's default export is a function that receives a GateConfig and
// declares through it, in the order of the files (load.ts):
//
//   export default (g: GateConfig) => {
//     g.host({ name: 'uu', arch: 'x64', root: '~/ctk-uu', env: {}, cores: [...], ssh: 'manuel@uu.local' });
//     g.suite({ name: 'spec/native', workspaces: ['apps/wasm'], argv: [...], ... });
//     g.campaign({ name: 'csmith', workspaces: ['apps/c'], items: { prefix: 'seed', count: 2000 }, ... });
//     g.timing({ name: 'bench/timed', argv: [...], ... });
//     g.inputRule('apps/c', ['!corpus/**']);          // what dependents read of a workspace, beyond the default
//     g.dataPins(root => ({ 'wasi-libc-…': 'sha256…' }));
//     g.onRequest(['interp', 'rv32emu']);            // engines whose suites run only when asked for
//     g.inert(['ttmp/']);                            // paths no suite reads: a change there reaches nothing
//     g.event('checkpoint', { ... });
//     g.join('test', { suites: ['spec/eh'], when: 'reached', strength: 'required', why: '…' });   // any file's number
//     g.suite.replace('spec/native', s => ({ ...s, expect: { ... } }));    // a later file builds on an earlier one
//     g.suite.remove('gb/image-check');
//   };
//
// How a configuration is composed (docs/config-api.md §1.1; CTK-033 design-doc/01 §6.0): a file's number only orders
// definitions of the same name (a replace or remove sees what earlier files declared; of two, the later wins); shared
// code is imported by name (`#gate/lib.ts`, the repository's package.json `imports`); and a suite joins an event with
// g.join, whose rows are collected while the files load and appended to the event's own rows after the last one.
//
// The gate itself knows no repository: everything about one is declared here. What is checked: unknown keys, missing
// or ill-typed required keys, a name declared twice (a later file replaces by name instead), a replace or remove of a
// name nobody declared, a suite with no inputs (unless `inputs.unenforced` says why), a workspace that is not one, a
// fetch, host or event that does not exist, and an event table that breaks the planner's rules (nothing below `pr`
// selects every suite; every pattern names a suite).

import { createHash } from 'node:crypto';
import { matches, readWorkspaces } from './select.ts';
import type { Workspace } from './select.ts';
import { EVENTS } from './types.ts';
import type { Campaign, Event, EventPolicy, Fetch, Host, Proposal, ServerConfig, Suite, Take, Timing } from './types.ts';

/** g.server's definition: where gated runs (ServerConfig, types.ts), and its dashboard (src/dash.ts): the port it
 * listens on, on the server host's loopback interface (default 8731), or false for none. The dashboard is declared here
 * rather than in types.ts, which is part of every job's harness (inputs.ts HARNESS_FILES): no job reads it */
export type ServerDef = ServerConfig & { dashboard?: { port: number } | false };

/** one loaded file of .gate.d/ (load.ts): what the client sends with each request */
export interface ConfigFile {
  /** its name in .gate.d/ (`30-suites-c.ts`, `55-eh-spec.local.ts`) */
  name: string;
  /** a worktree's own (`.local`, a git-ignored symlink, usually into its ticket's folder) */
  local: boolean;
  /** where a symlink points, relative to the repository when inside it */
  target?: string;
  sha256: string;
  text: string;
}

/** a row g.join added to an event, and the file that added it */
export interface Join {
  event: Event;
  take: Take;
  file: string;
}

/** what a declaration is, with the file that last set it and every file that touched it */
export interface Origin {
  file: string;
  files: string[];
}

/** a kind of named declaration: `g.suite(def)`, `g.suite.replace(name, fn)`, `g.suite.remove(name)` */
export interface Declare<T> {
  (def: T): void;
  replace(name: string, fn: (def: T) => T): void;
  remove(name: string): void;
  /** the declaration so far (undefined: none) */
  get(name: string): T | undefined;
}

export interface GateConfig {
  /** the repository's root (where .gate.d/ is) */
  readonly root: string;
  /** the file being loaded */
  readonly file: string;
  suite: Declare<Suite>;
  host: Declare<Host>;
  campaign: Declare<Campaign>;
  timing: Declare<Timing>;
  proposal: Declare<Proposal>;
  fetch: Declare<Fetch>;
  event: {
    (name: Event, policy: EventPolicy): void;
    replace(name: Event, fn: (p: EventPolicy) => EventPolicy): void;
    remove(name: Event): void;
    get(name: Event): EventPolicy | undefined;
  };
  /** add a row to an event, whichever file declares the event and whatever this file's number: joins are collected
   * while the files load and appended to the event's own rows after the last file, in the order they were declared.
   * The planner takes a suite by the first row that takes it, so a join adds a suite where the event's own rows do not
   * take it, and never changes the strength they give it. `event.get` does not show joins */
  join(event: Event, take: Take): void;
  /** what a workspace's dependents read of it, beyond the default (inputs.ts LIB_DEFAULT): globs relative to it,
   * appended (a `!` one takes paths away) */
  inputRule(workspace: string, globs: string[]): void;
  /** a provider of third-party data pins (name → sha256): called once the scripts have run, with the root */
  dataPins(provider: (root: string) => Record<string, string> | Promise<Record<string, string>>): void;
  /** engines whose suites run only when asked for (`--engines`, or a suite's exact name) */
  onRequest(engines: string[]): void;
  /** paths (prefixes from the root) no suite reads: a change there reaches nothing (checked by refs.ts) */
  inert(paths: string[]): void;
  /** where gated runs (src/deploy.ts) */
  server(s: ServerDef): void;
}

/** the configuration once every script has run */
export interface Config {
  root: string;
  /** the loaded files, in order */
  files: ConfigFile[];
  /** files in .gate.d/ that are not loaded (not `NN-name.{js,ts,mjs,mts}`), and why */
  ignored: string[];
  suites: Suite[];
  hosts: Record<string, Host>;
  events: Partial<Record<Event, EventPolicy>>;
  campaigns: Campaign[];
  timings: Timing[];
  proposals: Proposal[];
  fetches: Record<string, Fetch>;
  inputRules: Record<string, string[]>;
  onRequest: string[];
  inert: string[];
  server: ServerDef | null;
  /** third-party data by name → its pinned sha256 (the providers' answers, merged in order) */
  pins: Record<string, string>;
  /** by `kind:name` (`suite:spec/native`, `event:pr`, `inputRule:apps/c`, `join:test:0`) */
  origin: Map<string, Origin>;
  /** the rows g.join added, with the file that joined each: `events` holds them already, after each event's own rows
   * (the same objects: `take` identifies a joined row) */
  joins: Join[];
  /** the workspaces of the repository */
  workspaces: Workspace[];
  /** a hash of every loaded file (name, local, content) */
  hash: string;
  /** a hash of the `.local` files, or null when there are none: part of every fingerprint (src/inputs.ts) */
  localHash: string | null;
}

// ------------------------------------------------------------------ checks

const KEYS = {
  suite: { required: ['name', 'what', 'cwd', 'argv', 'report', 'arch', 'jobs', 'minutes', 'timeout', 'workspaces', 'expect', 'tiers'], optional: ['prefix', 'list', 'env', 'inputs', 'data', 'fetch', 'failuresAllowed', 'memoryHeavy', 'optIn', 'engine', 'upTo', 'batch'] },
  host: { required: ['name', 'arch', 'root', 'env', 'cores'], optional: ['ssh', 'envFile', 'thirdParty', 'timing', 'exclusive', 'quietCores', 'shared', 'node'] },
  campaign: { required: ['name', 'what', 'arch', 'jobs', 'minutes', 'timeout', 'items', 'workspaces'], optional: ['variant', 'inputs', 'needs', 'engine', 'argv', 'maxItems'] },
  timing: { required: ['name', 'what', 'arch', 'jobs', 'minutes', 'timeout', 'items', 'workspaces', 'argv'], optional: ['variant', 'inputs', 'needs', 'engine', 'results', 'list', 'build'] },
  timingBuild: { required: ['argv', 'jobs', 'minutes', 'timeout'], optional: [] },
  hostTiming: { required: ['groups'], optional: ['firm', 'holds'] },
  proposal: { required: ['name', 'what', 'arch', 'jobs', 'minutes', 'timeout', 'items', 'workspaces', 'why'], optional: ['variant', 'inputs', 'needs', 'engine'] },
  fetch: { required: ['name', 'what', 'argv'], optional: ['timeout', 'dir'] },
  event: { required: ['sentBy', 'runs', 'take', 'tier', 'mayTakeEverything', 'campaigns', 'timing', 'preemptible'], optional: ['campaignItems', 'budgetMin', 'maxItems'] },
  server: { required: ['host', 'hosts', 'sshHosts', 'dir', 'socket'], optional: ['dashboard'] },
  inputs: { required: [], optional: ['own', 'paths', 'tools', 'npm', 'unenforced'] },
  take: { required: ['suites', 'when', 'strength', 'why'], optional: [] },
} as const;

type Kind = keyof typeof KEYS;

class ConfigError extends Error {}

function checkKeys(kind: Kind, o: unknown, where: string): void {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new ConfigError(`${where}: not an object`);
  const { required, optional } = KEYS[kind];
  const known = new Set<string>([...required, ...optional]);
  for (const k of Object.keys(o)) if (!known.has(k)) throw new ConfigError(`${where}: unknown key \`${k}\` (${[...known].join(', ')})`);
  for (const k of required) if ((o as Record<string, unknown>)[k] === undefined) throw new ConfigError(`${where}: \`${k}\` is required`);
}

const strings = (v: unknown, what: string): void => {
  if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) throw new ConfigError(`${what}: a list of strings`);
};
const number = (v: unknown, what: string, min = 0): void => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) throw new ConfigError(`${what}: a number of at least ${min}`);
};
const ARCHS = ['x64', 'arm64'];
const archs = (v: unknown, what: string): void => {
  strings(v, what);
  for (const a of v as string[]) if (!ARCHS.includes(a)) throw new ConfigError(`${what}: ${a} is not an architecture (${ARCHS.join(', ')})`);
};

function checkSuite(s: Suite, where: string): void {
  checkKeys('suite', s, where);
  if (s.inputs !== undefined) checkKeys('inputs', s.inputs, `${where}, inputs`);
  strings(s.argv, `${where}, argv`);
  if (s.list) strings(s.list, `${where}, list`);
  if (!['records', 'node-test', 'exit'].includes(s.report)) throw new ConfigError(`${where}: report is records, node-test or exit`);
  archs(s.arch, `${where}, arch`);
  number(s.jobs, `${where}, jobs`, 1);
  if (s.upTo !== undefined) {
    number(s.upTo, `${where}, upTo`, 1);
    if (s.upTo < s.jobs) throw new ConfigError(`${where}: upTo (${s.upTo}) is less than jobs (${s.jobs}): it is the most a job may be granted`);
  }
  if (s.batch !== undefined) {
    number(s.batch, `${where}, batch`, 1);
    if (!s.list) throw new ConfigError(`${where}: batch needs items (a list): a batch is a runner process on some of them`);
    if (s.report !== 'records') throw new ConfigError(`${where}: batch needs report: 'records' (the job contract: a line per item in GATED_RESULTS)`);
  }
  number(s.minutes, `${where}, minutes`);
  number(s.timeout, `${where}, timeout`);
  strings(s.workspaces, `${where}, workspaces`);
  for (const d of s.data ?? []) if (d.startsWith('/') || d.includes('..')) throw new ConfigError(`${where}: data ${d} is not a path under the third-party directory`);
  if (!s.workspaces.length && !s.inputs?.paths?.length && !s.inputs?.unenforced) throw new ConfigError(`${where}: no inputs (no workspaces, no inputs.paths): declare what it reads, or inputs.unenforced with why it cannot be`);
  for (const [k, e] of Object.entries(s.expect)) {
    const mins = typeof e.min === 'number' ? [e.min] : Object.values(e.min);
    if (!mins.length || mins.some(m => typeof m !== 'number' || m < 1)) throw new ConfigError(`${where}: expect.${k}: a positive minimum`);
  }
}

function checkFamily(kind: 'campaign' | 'timing' | 'proposal', f: Campaign | Timing | Proposal, where: string): void {
  checkKeys(kind, f, where);
  if (f.inputs !== undefined) checkKeys('inputs', f.inputs, `${where}, inputs`);
  archs(f.arch, `${where}, arch`);
  number(f.jobs, `${where}, jobs`);
  number(f.minutes, `${where}, minutes`);
  number(f.timeout, `${where}, timeout`);
  strings(f.workspaces, `${where}, workspaces`);
  if (!Array.isArray(f.items) && (typeof f.items.prefix !== 'string' || !(f.items.count >= 1))) throw new ConfigError(`${where}: items is a list, or { prefix, count }`);
  if ('argv' in f && f.argv !== undefined) strings(f.argv, `${where}, argv`);
  if ('list' in f && f.list !== undefined) strings(f.list, `${where}, list`);
  if ('build' in f && f.build !== undefined) {
    const b = f.build;
    if (typeof b !== 'object' || b === null) throw new ConfigError(`${where}: build is { argv, jobs, minutes, timeout }`);
    checkKeys('timingBuild', b, `${where}, build`);
    strings(b.argv, `${where}, build.argv`);
    number(b.jobs, `${where}, build.jobs`);
    number(b.minutes, `${where}, build.minutes`);
    number(b.timeout, `${where}, build.timeout`);
  }
}

/** a host's timing slots (CTK-043): CPUs by L3 group, each once; the firm groups first; the holds of every group fit
 * in its cores */
function checkTiming(t: NonNullable<Host['timing']>, cores: number, where: string): void {
  const shape = `${where}: timing is { groups: [[cpu, …], …], firm?, holds? }: the timing CPUs by L3 group, at least one, each CPU once`;
  if (typeof t !== 'object' || t === null || !Array.isArray(t.groups) || !t.groups.length) throw new ConfigError(shape);
  checkKeys('hostTiming', t, `${where}, timing`);
  const cpus = t.groups.flat();
  if (t.groups.some(g => !Array.isArray(g) || !g.length) || cpus.some(c => !Number.isInteger(c) || c < 0) || new Set(cpus).size !== cpus.length) throw new ConfigError(shape);
  if (t.firm !== undefined && (!Number.isInteger(t.firm) || t.firm < 0 || t.firm > t.groups.length))
    throw new ConfigError(`${where}: timing.firm is how many groups, the first ones, are firm: a whole number from 0 to ${t.groups.length}`);
  if (t.holds !== undefined && (!Number.isInteger(t.holds) || t.holds < 1 || t.holds * t.groups.length > cores))
    throw new ConfigError(`${where}: timing.holds is the cores a group holds while one of its slots is in use, a whole number from 1, and every group's together fit in its ${cores} cores`);
}

function checkTake(t: Take, where: string): void {
  checkKeys('take', t, where);
  strings(t.suites, `${where}.suites`);
  if (!['own', 'reached', 'rest'].includes(t.when)) throw new ConfigError(`${where}: when is own, reached or rest`);
  if (!['required', 'recommended'].includes(t.strength)) throw new ConfigError(`${where}: strength is required or recommended`);
}

/** an event that may not take every suite (the planner refuses a plan that does) has no row that always would */
function checkEverything(p: EventPolicy, rows: Take[], where: string): void {
  const all = rows.find(t => t.suites.includes('*') && t.when !== 'own');
  if (!p.mayTakeEverything && all) throw new ConfigError(`${where}: a row takes \`*\` ${all.when}, which selects every suite: only an event that mayTakeEverything may`);
}

function checkEvent(name: Event, p: EventPolicy, where: string): void {
  if (!EVENTS.includes(name)) throw new ConfigError(`${where}: no event ${name} (${EVENTS.join(', ')})`);
  checkKeys('event', p, where);
  for (const [i, t] of p.take.entries()) checkTake(t, `${where}, take[${i}]`);
  if (!['none', 'once', 'unless-parts', 'all'].includes(p.campaigns)) throw new ConfigError(`${where}: campaigns is none, once, unless-parts or all`);
  checkEverything(p, p.take, where);
}

// ------------------------------------------------------------------ the builder

/** the declarations of one load, and the GateConfig each script receives */
export class Builder {
  readonly root: string;
  file = '';
  private kinds = {
    suite: new Map<string, Suite>(),
    host: new Map<string, Host>(),
    campaign: new Map<string, Campaign>(),
    timing: new Map<string, Timing>(),
    proposal: new Map<string, Proposal>(),
    fetch: new Map<string, Fetch>(),
    event: new Map<string, EventPolicy>(),
  };
  private rules = new Map<string, string[]>();
  private providers: { file: string; fn: (root: string) => Record<string, string> | Promise<Record<string, string>> }[] = [];
  private slow: string[] = [];
  private inertPaths: string[] = [];
  private srv: ServerDef | null = null;
  private joins: Join[] = [];
  readonly origin = new Map<string, Origin>();

  constructor(root: string) {
    this.root = root;
  }

  private touch(key: string): void {
    const o = this.origin.get(key);
    this.origin.set(key, { file: this.file, files: o ? [...new Set([...o.files, this.file])] : [this.file] });
  }

  private declarer<T extends { name: string }>(kind: Exclude<keyof Builder['kinds'], 'event'>, check: (v: T, where: string) => void): Declare<T> {
    const map = this.kinds[kind] as unknown as Map<string, T>;
    const where = (name: string) => `${this.file}: ${kind} ${name}`;
    const fn = ((def: T) => {
      const name = (def as { name?: unknown })?.name;
      if (typeof name !== 'string' || !name) throw new ConfigError(`${this.file}: a ${kind} needs a name`);
      if (map.has(name)) throw new ConfigError(`${where(name)}: declared already (in ${this.origin.get(`${kind}:${name}`)?.file}); a later file changes it with ${kind}.replace`);
      check(def, where(name));
      map.set(name, structuredClone(def));
      this.touch(`${kind}:${name}`);
    }) as Declare<T>;
    fn.replace = (name, f) => {
      const old = map.get(name);
      if (!old) throw new ConfigError(`${where(name)}: replace of a ${kind} nobody declared`);
      const def = f(structuredClone(old));
      if (def.name !== name) throw new ConfigError(`${where(name)}: replace may not rename it (to ${def.name})`);
      check(def, where(name));
      map.set(name, structuredClone(def));
      this.touch(`${kind}:${name}`);
    };
    fn.remove = name => {
      if (!map.delete(name)) throw new ConfigError(`${where(name)}: remove of a ${kind} nobody declared`);
      this.touch(`${kind}:${name}`);
    };
    fn.get = name => {
      const v = map.get(name);
      return v ? structuredClone(v) : undefined;
    };
    return fn;
  }

  /** the API a script's default export receives */
  api(): GateConfig {
    const b = this;
    const events = this.kinds.event;
    const ev = ((name: Event, p: EventPolicy) => {
      if (events.has(name)) throw new ConfigError(`${b.file}: event ${name}: declared already (in ${b.origin.get(`event:${name}`)?.file}); a later file changes it with event.replace`);
      checkEvent(name, p, `${b.file}: event ${name}`);
      events.set(name, structuredClone(p));
      b.touch(`event:${name}`);
    }) as GateConfig['event'];
    ev.replace = (name, f) => {
      const old = events.get(name);
      if (!old) throw new ConfigError(`${b.file}: event ${name}: replace of an event no file before this one declared (files load by number; to add a suite to an event from a file of any number: g.join('${name}', row))`);
      const p = f(structuredClone(old));
      checkEvent(name, p, `${b.file}: event ${name}`);
      events.set(name, structuredClone(p));
      b.touch(`event:${name}`);
    };
    ev.remove = name => {
      if (!events.delete(name)) throw new ConfigError(`${b.file}: event ${name}: remove of an event nobody declared`);
      b.touch(`event:${name}`);
    };
    ev.get = name => {
      const p = events.get(name);
      return p ? structuredClone(p) : undefined;
    };
    return {
      root: this.root,
      get file() {
        return b.file;
      },
      suite: this.declarer<Suite>('suite', checkSuite),
      host: this.declarer<Host>('host', (h, where) => {
        checkKeys('host', h, where);
        archs([h.arch], `${where}, arch`);
        strings(h.cores, `${where}, cores`);
        if (!h.cores.length) throw new ConfigError(`${where}: no cores`);
        if (h.timing !== undefined) checkTiming(h.timing, h.cores.length, where);
      }),
      campaign: this.declarer<Campaign>('campaign', (f, w) => checkFamily('campaign', f, w)),
      timing: this.declarer<Timing>('timing', (f, w) => checkFamily('timing', f, w)),
      proposal: this.declarer<Proposal>('proposal', (f, w) => checkFamily('proposal', f, w)),
      fetch: this.declarer<Fetch>('fetch', (f, where) => {
        checkKeys('fetch', f, where);
        strings(f.argv, `${where}, argv`);
      }),
      event: ev,
      join(event, take) {
        const where = `${b.file}: join ${event}`;
        if (!EVENTS.includes(event)) throw new ConfigError(`${where}: no event ${event} (${EVENTS.join(', ')})`);
        checkTake(take, `${where}, its row`);
        b.joins.push({ event, take: structuredClone(take), file: b.file });
        b.touch(`join:${event}:${b.joins.length - 1}`);
      },
      inputRule(workspace, globs) {
        strings(globs, `${b.file}: inputRule ${workspace}`);
        b.rules.set(workspace, [...(b.rules.get(workspace) ?? []), ...globs]);
        b.touch(`inputRule:${workspace}`);
      },
      dataPins(fn) {
        if (typeof fn !== 'function') throw new ConfigError(`${b.file}: dataPins takes a function (root) => pins`);
        b.providers.push({ file: b.file, fn });
      },
      onRequest(engines) {
        strings(engines, `${b.file}: onRequest`);
        b.slow = [...new Set([...b.slow, ...engines])];
        b.touch('onRequest:');
      },
      inert(paths) {
        strings(paths, `${b.file}: inert`);
        for (const p of paths) if (p.startsWith('/') || !p.endsWith('/')) throw new ConfigError(`${b.file}: inert ${p}: a directory from the root, ending in /`);
        b.inertPaths = [...new Set([...b.inertPaths, ...paths])];
        b.touch('inert:');
      },
      server(s) {
        checkKeys('server', s, `${b.file}: server`);
        const dash = s.dashboard;
        if (dash !== undefined && dash !== false && !(dash && typeof dash === 'object' && Object.keys(dash).join() === 'port' && Number.isInteger(dash.port) && dash.port > 0 && dash.port < 65536))
          throw new ConfigError(`${b.file}: server: dashboard is { port } (1-65535) or false`);
        b.srv = structuredClone(s);
        b.touch('server:');
      },
    };
  }

  /** every script has run: the checks across files, the data pins, and the configuration */
  async finish(files: ConfigFile[], ignored: string[], workspaces?: Workspace[]): Promise<Config> {
    const ws = workspaces ?? readWorkspaces(this.root);
    const dirs = new Set(ws.map(w => w.dir));
    const suites = [...this.kinds.suite.values()];
    const at = (kind: string, name: string) => this.origin.get(`${kind}:${name}`)?.file ?? '?';
    for (const s of suites) {
      for (const w of s.workspaces) if (!dirs.has(w)) throw new ConfigError(`${at('suite', s.name)}: suite ${s.name}: ${w} is not a workspace (${[...dirs].join(', ')})`);
      for (const f of s.fetch ?? []) if (!this.kinds.fetch.has(f)) throw new ConfigError(`${at('suite', s.name)}: suite ${s.name}: no fetch ${f} (g.fetch)`);
    }
    for (const kind of ['campaign', 'timing', 'proposal'] as const)
      for (const f of this.kinds[kind].values()) for (const w of f.workspaces) if (!dirs.has(w)) throw new ConfigError(`${at(kind, f.name)}: ${kind} ${f.name}: ${w} is not a workspace`);
    for (const w of this.rules.keys()) if (!dirs.has(w)) throw new ConfigError(`${this.origin.get(`inputRule:${w}`)?.file}: inputRule ${w}: not a workspace`);
    for (const [name, p] of this.kinds.event)
      for (const t of p.take)
        for (const pat of t.suites)
          if (!suites.some(s => matches(s.name, pat))) throw new ConfigError(`${at('event', name)}: event ${name}: ${pat} names no suite`);
    // the joins, after every file: each to an event some file declared, appended to its own rows in declaration order
    const events = new Map([...this.kinds.event].map(([name, p]) => [name, { ...p, take: [...p.take] }]));
    for (const j of this.joins) {
      const where = `${j.file}: join ${j.event}`;
      const p = events.get(j.event);
      if (!p) throw new ConfigError(`${where}: no file declares event ${j.event} (events: ${[...events.keys()].join(', ') || 'none'})`);
      for (const pat of j.take.suites) if (!suites.some(s => matches(s.name, pat))) throw new ConfigError(`${where}: ${pat} names no suite`);
      checkEverything(p, [j.take], where);
      p.take.push(j.take);
    }
    if (this.srv) {
      for (const h of [this.srv.host, ...this.srv.hosts]) {
        const host = this.kinds.host.get(h);
        if (!host) throw new ConfigError(`${this.origin.get('server:')?.file}: server: no host ${h}`);
        if (!host.ssh) throw new ConfigError(`${this.origin.get('server:')?.file}: server: host ${h} has no ssh`);
      }
      for (const h of this.srv.sshHosts) if (!this.srv.hosts.includes(h) || h === this.srv.host) throw new ConfigError(`${this.origin.get('server:')?.file}: server: sshHosts ${h} is not one of the other hosts`);
    }
    const pins: Record<string, string> = {};
    for (const p of this.providers)
      try {
        Object.assign(pins, await p.fn(this.root));
      } catch (e) {
        throw new ConfigError(`${p.file}: dataPins: ${(e as Error).message}`);
      }
    const h = (fs: ConfigFile[]) => createHash('sha256').update(JSON.stringify(fs.map(f => [f.name, f.local, f.sha256]))).digest('hex').slice(0, 16);
    const local = files.filter(f => f.local);
    return {
      root: this.root,
      files,
      ignored,
      suites,
      hosts: Object.fromEntries(this.kinds.host),
      events: Object.fromEntries(events) as Partial<Record<Event, EventPolicy>>,
      campaigns: [...this.kinds.campaign.values()],
      timings: [...this.kinds.timing.values()],
      proposals: [...this.kinds.proposal.values()],
      fetches: Object.fromEntries(this.kinds.fetch),
      inputRules: Object.fromEntries(this.rules),
      onRequest: this.slow,
      inert: this.inertPaths,
      server: this.srv,
      pins,
      origin: this.origin,
      joins: this.joins,
      workspaces: ws,
      hash: h(files),
      localHash: local.length ? h(local) : null,
    };
  }
}

export { ConfigError };

/** a family's items, from a list or a prefix and count */
export const itemsOf = (items: string[] | { prefix: string; count: number }, count?: number): string[] =>
  Array.isArray(items) ? (count === undefined ? [...items] : items.slice(0, count)) : Array.from({ length: count ?? items.count }, (_, i) => `${items.prefix}${i + 1}`);
