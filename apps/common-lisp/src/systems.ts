import { Collection, Documented } from '@go-go-golems/compiler-toolkit';
import { asdfSource } from './asdf.ts';
import { bytes, digest } from './system-facts.ts';
import { segment, type FileSystem } from './world/file-system.ts';
import { type Session } from './world/session.ts';

const bootstrapDigest = 'ef71e0481382d3f6f45a7cbb17dd7446597e400cb81b5a4bf02aa85c0bfc6edb';

// Reproduce make-asdf.sh's build_asdf from the installed upstream tree.
// Never execute a shell script or look up a host installation.
function bootstrap(files: FileSystem, root: string) {
  function read(file: string) {
    const data = bytes(files, root + file);
    if (!data) throw Error('missing ASDF source ' + root + file);
    return data;
  }
  const script = new TextDecoder().decode(read('make-asdf.sh'));
  const parts = ['header_lisp', 'driver_lisp', 'defsystem_lisp'].flatMap(key => {
    const match = new RegExp('^' + key + '="([^"]+)"', 'm').exec(script);
    if (!match) throw Error('missing ASDF source group ' + key);
    return match[1].split(' ');
  });
  const source = Buffer.concat(parts.map(file => {
    file.split('/').forEach(segment);
    return read(file);
  }));
  if (digest(source) !== bootstrapDigest) throw Error('expected the pinned ASDF 3.3.7.3 bootstrap');
  return asdfSource(source.toString('utf8'));
}

function directory(path: string) {
  if (!path.startsWith('/') || /[?*]/.test(path)) throw Error('expected an absolute directory');
  if (!path.endsWith('/')) path += '/';
  if (path !== '/') path.slice(1, -1).split('/').forEach(segment);
  return path;
}

function literal(value: string) { return '"' + value.replace(/["\\]/g, '\\$&') + '"'; }

type Configuration = { bootstrap: string; sources: string[]; artifacts: string; revision: string };
export type SystemEvent = Readonly<{
  id: string; operation: string; component: string; outcome: 'done' | 'failed' | 'current' | 'stale';
  input?: string; output?: string; cause?: string; key?: string; previous?: string;
}>;

export class SystemAction extends Documented<SystemEvent> {
  private readonly event: SystemEvent;
  constructor(event: SystemEvent) {
    super();
    this.event = event;
    this.doc(({ params }) => ({ summary: params.operation + ' ' + params.component + ' ' + params.outcome }));
  }
  protected settings() { return this.describe(); }
  describe(): SystemEvent { return { ...this.event }; }
}

/** One live ASDF installation, using the session's Lisp compiler and the
 * caller's filesystem. Configure it before the first operation. */
export class Systems extends Documented<Configuration> {
  private readonly session: Session;
  private readonly files: FileSystem;
  private readonly config: Configuration;
  private readonly events = new Map<string, SystemAction>();
  private readonly history = new Collection('unknown ASDF action', this.events, e => e.describe().id);
  private observer?: (event: SystemEvent) => void;
  private active = false;
  constructor(session: Session, files: FileSystem, asdf: string) {
    super();
    this.session = session;
    this.files = files;
    this.config = { bootstrap: directory(asdf), sources: [], artifacts: '/cache/', revision: '' };
    this.doc({ summary: 'Compile and load trusted systems with the ASDF planner in a CTK session.' });
  }
  protected settings() { return this.describe(); }
  describe(): Configuration { return { ...this.config, sources: this.config.sources.slice() }; }
  actions() { return this.history; }
  observe(observer?: (event: SystemEvent) => void): this { this.observer = observer; return this; }
  sources(...roots: string[]): this {
    if (this.active) throw Error('ASDF is already initialized');
    this.config.sources.push(...roots.map(directory));
    return this;
  }
  artifacts(root: string, revision: string): this {
    if (this.active) throw Error('ASDF is already initialized');
    this.config.artifacts = directory(root);
    this.config.revision = revision;
    return this;
  }
  private record(event: Omit<SystemEvent, 'id'>) {
    const id = String(this.events.size);
    const action = new SystemAction({ id, ...event });
    this.events.set(id, action);
    this.observer?.(action.describe());
  }

  /** Requires the caller to authorize read-time evaluation for this trusted code. */
  boot(): this {
    if (this.active) return this;
    const { session, config, files } = this;
    const { world } = session, before = world.current;
    const source = bootstrap(files, config.bootstrap);
    const registry = config.sources.map(path => '(:directory #P' + literal(path) + ')').join(' ');
    const cache = literal(config.artifacts);
    try {
      world.current = world.findPackage('COMMON-LISP-USER')!;
      session.files(files);
      session.evaluate(`(defvar ctk::*asdf-settings*
                           '(("XDG_CACHE_HOME" . ${cache})
                             ("XDG_DATA_HOME" . "/data/")
                             ("XDG_CONFIG_HOME" . "/config/")))
                        (pushnew :linux *features*) (pushnew :unix *features*)
                        (pushnew :asdf-unicode *features*)
                        (pushnew (intern (machine-type) :keyword) *features*)
                        (setf *default-pathname-defaults* #P"/")`);
      session.evaluate(source, 'asdf.lisp');
      session.evaluate(`(in-package :cl-user)
                        (asdf:initialize-source-registry
                          '(:source-registry ${registry} :ignore-inherited-configuration))
                        (asdf:initialize-output-translations
                          '(:output-translations (t #P${cache}) :ignore-inherited-configuration))`);
      session.platform().install(world.findPackage('CTK')!.intern('%SYSTEM-EVENT'), 3, ([op, name, ok]) => {
        this.record({ operation: world.heap.text(op), component: world.heap.text(name),
          outcome: ok === world.nil ? 'failed' : 'done' });
        return [world.nil];
      });
      session.evaluate(methods, 'ctk-asdf.lisp');
      this.active = true;
      return this;
    } finally { world.current = before; }
  }

  load(name: string): this { return this.perform('load-op', name); }
  perform(operation: string, name: string): this {
    this.boot();
    this.session.evaluate(`(asdf:operate ${literal(operation)} ${literal(name)})`);
    return this;
  }
}

export function systems(session: Session, files: FileSystem, asdf = '/cl-asdf/') {
  return new Systems(session, files, asdf);
}

const methods = `
(defmethod asdf:perform :around ((op asdf:test-op) (component asdf:system))
  (let ((ok nil))
    (unwind-protect (multiple-value-prog1 (call-next-method) (setf ok t))
      (ctk::%system-event "test-op" (asdf:component-name component) ok))))
`;
