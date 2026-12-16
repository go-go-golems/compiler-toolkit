import { Collection, Documented } from '@go-go-golems/compiler-toolkit';
import { asdfSource } from './asdf.ts';
import { bytes, digest, SystemFacts, type Evidence } from './system-facts.ts';
import type { Word } from './world/heap.ts';
import { unpack } from './world/list.ts';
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
export type SystemEvent = Readonly<Evidence & {
  id: string; operation: string; component: string; outcome: 'done' | 'failed' | 'current' | 'stale';
  input?: string; output?: string;
}>;

export class SystemAction extends Documented<SystemEvent> {
  private readonly event: SystemEvent;
  constructor(event: SystemEvent) {
    super();
    this.event = event;
    this.doc(({ params }) => ({ summary: params.operation + ' ' + params.component + ' ' + params.outcome }));
  }
  protected settings() { return this.describe(); }
  describe(): SystemEvent {
    const { inputs } = this.event;
    return { ...this.event, inputs: inputs?.map(([path, sha]) => [path, sha] as const) };
  }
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
                          '(:output-translations (t ${cache}) :ignore-inherited-configuration))`);
      const { signature, facts } = this.connect();
      session.evaluate(`(defvar ctk::*system-context*
                           '("${signature}" "${facts.origin}" "${digest(source)}"))
                         (defvar ctk::*system-installed* (make-hash-table :test 'equal))`);
      session.evaluate(methods, 'ctk-asdf.lisp');
      this.active = true;
      return this;
    } finally { world.current = before; }
  }

  /** Reattach host functions during image restoration. The restored image
   * owns ASDF's registry, methods and the identities of installed objects. */
  resume(): this {
    if (!this.active) {
      this.connect();
      this.active = true;
    }
    return this;
  }

  private connect() {
    const { session, files, config } = this, { world } = session;
    const signature = digest(JSON.stringify([bootstrapDigest, digest(methods), config.bootstrap, config.sources, config.artifacts]));
    const policy = digest(JSON.stringify([signature, config.revision]));
    const facts = new SystemFacts(files, config.artifacts, policy, !!config.revision);
    const names = world.package('CTK');
    const text = (word: Word) => world.heap.text(word);
    const optional = (word: Word) => word === world.nil ? undefined : text(word);
    session.files(facts.files);
    session.onCompile(e => facts.compiled(e.input, e.compileOnly, e.output));
    session.platform().install(names.intern('%SYSTEM-ACTION'), 9, args => {
      const [check, op, name, inFile, outFile, dependencies, features, context, installed] = args;
      const [registry, origin, port] = unpack(world, context).map(text);
      if (registry !== signature) throw Error('ASDF registry or implementation differs from the saved image');
      const operation = text(op), component = text(name), input = optional(inFile), output = optional(outFile);
      const action = { operation, component, input, output, origin, port, previous: optional(installed),
        dependencies: unpack(world, dependencies).map(text), features: unpack(world, features).map(text) };
      if (check === world.nil) {
        facts.begin(action);
        return [world.nil];
      }
      const { current, ...evidence } = facts.check(action);
      if (operation === 'compile-op' || !current)
        this.record({ operation, component, input, output, ...evidence, outcome: current ? 'current' : 'stale' });
      return [current ? world.t : world.nil];
    });
    session.platform().install(names.intern('%SYSTEM-DONE'), 1, ([ok]) => {
      const event = facts.end(ok !== world.nil);
      this.record({ ...event, outcome: ok === world.nil ? 'failed' : 'done' });
      const { operation, input, key } = event;
      if (ok === world.nil || !input || !key || operation === 'compile-op') return [world.nil];
      return world.heap.scope(keep => [keep(world.heap.string(input)), world.heap.string(key)]);
    });
    return { signature, facts };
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

// The planner resolves conditional edges, generated dependencies and
// user methods. Traverse that graph solely to collect the ordered inputs,
// including provider objects and the .asd file behind a prepare operation.
const methods = `
(defun ctk::%system-inputs (op component)
  (let ((seen (make-hash-table :test 'equal)) (files nil))
    (labels ((visit (o c)
               (let ((key (cons o c)))
                 (unless (gethash key seen)
                   (setf (gethash key seen) t)
                   (asdf/plan:map-direct-dependencies o c #'visit)
                   (dolist (file (asdf:input-files o c))
                     (when file (pushnew (namestring file) files :test #'equal)))))))
      (visit op component))
    (nreverse files)))

(defun ctk::%system-visit (check kind op c)
  (let* ((compilep (equal kind "compile-op"))
         (input (unless (equal kind "test-op") (first (asdf:input-files op c))))
         (outputs (when compilep (asdf:output-files op c)))
         (output (unless (rest outputs) (first outputs))))
    (ctk::%system-action check kind (asdf:component-name c)
                         (and input (namestring input)) (and output (namestring output))
                         (cond (compilep (ctk::%system-inputs op c))
                               (input (list (namestring input))))
                         (list* (uiop:implementation-identifier)
                                (if *read-eval* "READ-EVAL" "READ-ONLY")
                                (symbol-name (readtable-case *readtable*))
                                (symbol-name *read-default-float-format*)
                                (write-to-string *read-base* :base 10)
                                (loop for f in *features*
                                  collect (or (and (symbol-package f) (package-name (symbol-package f))) "")
                                  collect (symbol-name f)))
                         ctk::*system-context*
                         (when input (gethash (namestring input) ctk::*system-installed*)))))

${[
  ['define-op', 'system'], ['compile-op', 'cl-source-file'],
  ['load-op', 'cl-source-file'], ['test-op', 'system'],
].map(([kind, type]) => {
  const params = `((op asdf:${kind}) (c asdf:${type}))`;
  return `
(defmethod asdf:perform :around ${params}
  (ctk::%system-visit nil "${kind}" op c)
  (let ((ok nil))
    (unwind-protect (multiple-value-prog1 (call-next-method) (setf ok t))
      (multiple-value-bind (input key) (ctk::%system-done ok)
        (when input (setf (gethash input ctk::*system-installed*) key))))))
${kind === 'test-op' ? '' : `
(defmethod asdf:operation-done-p :around ${params}
  (and (call-next-method) (ctk::%system-visit t "${kind}" op c)))`}`;
}).join('\n')}
`;
