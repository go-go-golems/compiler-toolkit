import { Documented, tk } from '@go-go-golems/compiler-toolkit';
import { entryPoint, Image, readImage, restoreImage, saveImage } from './image.ts';
import type { ArtifactLimits } from './artifact.ts';
import { installCompilation } from './compiler-symbols.ts';
import { Conditions, type Prompt } from './conditions.ts';
import type { Debugger } from './debugger.ts';
import { Streams, type Sink, type Source } from './streams.ts';
import { installIteration } from './loop.ts';
import { Classes } from './classes.ts';
import { installDocumentation } from './documentation.ts';
import type { DispatchControl } from './generic-cache.ts';
import { Generics } from './generics.ts';
import { installClassNames } from './object-protocol.ts';
import { installStructures } from './structures.ts';
import { installStreamOperations } from './stream-ops.ts';
import { installStreamMacros } from './stream-macros.ts';
import { Paths, type FileSystem } from './files.ts';
import type { FileContext } from './file-loader.ts';
import { pathnameText } from './pathnames.ts';
import { Reading } from './read.ts';
import type { Deployment } from './backend.ts';
import { bytecodeCompiler } from './bytecode.ts';
import { declarations, Environment, situations } from './environment.ts';
import { Expansion, MacroRuntime } from './expand.ts';
import type { ExpansionEvent } from './expand.ts';
import type { Word } from './heap.ts';
import { installLoadForms } from './load-forms.ts';
import { Machine } from './machine.ts';
import { Platform } from './platform.ts';
import type { Occurrence, Reader } from './reader.ts';
import { occurrence, Syntax } from './syntax.ts';
import { link, snapshot, UnitBuilder } from './unit.ts';
import type { CompiledFile, LoadForms } from './unit.ts';
import { World } from './world.ts';
import { describeLibrary, prepareLibrary, startupModules } from './library.ts';
import { sources } from './library-sources.ts';

type FileMode = { builder: UnitBuilder; alsoNow: boolean; status: { compileOnly: boolean } };
export type CompileEvent = Readonly<{ input: string; output: string; compileOnly: boolean }>;

/** One synchronous evaluator. Results are borrowed until the next submission. */
export class KernelSession extends Documented {
  readonly world: World;
  private readonly machine: Machine;
  private readonly macros: MacroRuntime;
  private readonly generics: Generics;
  private readonly classes: Classes;
  private readonly customLiteral: (obj: Word) => boolean;
  private readonly conditions: Conditions;
  private readonly streams: Streams;
  private readonly platformServices: Platform;
  private readonly paths: Paths;
  private readonly reading: Reading;
  private result: Word[] = [];
  private running = false;
  private readonly listeners = new Set<(event: CompileEvent) => void>();
  private backend?: Deployment;
  private release?: () => void;

  constructor(world = new World()) {
    super();
    this.world = world;
    this.machine = new Machine(world);
    // One host operation creates a fresh seed. The library owns the
    // generator, its copyable state and the default dynamic binding.
    const half = () => BigInt(Math.floor(Math.random() * 2 ** 32));
    this.machine.define('CTK:RANDOM-SEED', 0, () => [world.heap.integer(half() << 32n | half())]);
    this.macros = new MacroRuntime(world, this.machine, (form, env) => this.process(form, env));
    this.streams = new Streams(world, this.machine);
    installStreamMacros(this.macros);
    installIteration(this.macros);
    world.types.bootstrap();
    this.generics = new Generics(world, this.machine, this.macros);
    installStreamOperations(this.streams, this.generics);
    installClassNames(world, this.machine, this.generics);
    installDocumentation(world, this.machine, this.generics);
    installStructures(this.machine, this.macros);
    this.reading = new Reading(world, this.machine, this.streams);
    this.paths = new Paths(world, this.machine, this.streams);
    this.conditions = new Conditions(world, this.machine, this.macros, source => this.nested(() => {
      this.read(source, '<debugger>');
      return this.result;
    }), this.streams, this.generics, obj => this.classes.slotNames(obj));
    this.classes = new Classes(world, this.machine, this.macros, this.generics, this.conditions.classes);
    this.customLiteral = installLoadForms(world, this.machine, this.generics, this.classes);
    installCompilation(this.macros, this.conditions);
    this.platformServices = new Platform(this.streams, key => {
      const source = sources.find(s => s.module === key);
      if (!source) return false;
      this.nested(() => this.fileScope('LOAD', undefined, () => this.read(source.text, source.file)));
      return true;
    });
    // One temporary reader covers the current packet and the condition
    // prepared after startup. Neither is a persistent image root.
    this.release = world.heap.roots(() => {
      const { storage } = this.machine;
      return storage ? [storage.condition, ...this.result] : this.result;
    });
    this.paths.installCompiler({
      compile: (info, source, save) => this.nested(() => this.conditions.compiling(() =>
        this.fileScope('COMPILE-FILE', info, () => world.heap.scope(keep => {
          const { unit, compileOnly } = this.compileSource(source, info.file, info.print);
          const output = keep(save(unit));
          if (this.listeners.size) {
            const event = Object.freeze({ input: info.file, output: pathnameText(world, output), compileOnly });
            for (const listener of [...this.listeners]) listener(event);
          }
          return output;
        })))),
      load: (info, input) => this.nested(() => this.fileScope('LOAD', info, () => {
        if (typeof input === 'object') this.install(input, info.print);
        else this.read(input, info.file, undefined, info.print);
      })),
    });
    this.doc({ summary: 'Evaluate successive forms, compile source files and load verified units into a live world.' });
  }

  /** Configure this session's host services. Inspection never invokes a provider. */
  platform(): Platform { return this.platformServices; }

  /** Control selection reuse for future calls, including already loaded code. */
  dispatch(): DispatchControl { return this.generics.lookup; }

  /** Schedule a backend for future units. Omit for bytecode. Existing units keep their selection. */
  use(backend?: Deployment): this { this.backend = backend; return this; }
  /** Receive detached descriptions of actual expansions. Omit to stop observation. */
  observe(observer?: (event: ExpansionEvent) => void): this { this.macros.observe = observer; return this; }

  /** Observe a completed Lisp COMPILE-FILE after publication. Return a disposer. */
  onCompile(listener: (event: CompileEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Stops are synchronous. A restart can transfer directly into suspended code. */
  debug(callback?: Debugger): this { this.conditions.debug = callback; return this; }
  output(write?: Sink): this { this.streams.sink = write; return this; }
  input(read?: Source): this { this.streams.readInput = read; return this; }
  /** A provider is an explicit capability and remains owned by its caller. */
  files(provider?: FileSystem): this { this.paths.files(provider); return this; }
  /** #. also requires a true dynamic *READ-EVAL* binding. */
  readEval(enabled = true): this { this.reading.readEval(enabled); return this; }
  /** The caller closes the reader if it stops before EOF. */
  source(text: string, file = '<string>'): Reader {
    if (!this.release) throw Error('session is closed');
    return this.reading.source(text, file);
  }
  prompt(read?: Prompt): this { this.conditions.prompt = read; return this; }

  close() {
    if (this.running) throw Error('cannot close an active session');
    const release = this.release;
    this.release = undefined;
    this.listeners.clear();
    this.result = [];
    try {
      try { this.platformServices.close(); }
      finally { this.streams.dispose(); }
    } finally {
      // A host disposer may collect or throw during shutdown.
      release?.();
      this.conditions.close();
      this.classes.close();
      this.generics.close();
      this.machine.close();
    }
  }
  describe() {
    return { ...this.machine.describe(), heap: this.world.heap.describe(), recoveryWords: this.machine.storage?.reservation.words ?? 0,
      streams: this.streams.describe(), dispatch: this.generics.lookup.describe() };
  }

  protected runtime() {
    return {
      machine: this.machine, generics: this.generics, classes: this.classes, conditions: this.conditions,
      streams: this.streams, reading: this.reading, paths: this.paths, platform: this.platformServices, backend: this.backend,
    };
  }

  /** Call a Lisp function designator without reading or compiling a wrapper. */
  call(fn: Word, ...args: Word[]): readonly Word[] {
    return this.submit(() => {
      this.result = this.machine.call(fn, args);
      return this.result.slice();
    });
  }

  protected submit<T>(perform: () => T) {
    if (!this.release) throw Error('session is closed');
    if (this.running) throw Error('session is already evaluating');
    this.running = true;
    this.result = [];
    try {
      return perform();
    } finally {
      try {
        try { this.platformServices.reap(); }
        finally { this.streams.reap(); }
      } finally { this.running = false; }
    }
  }

  /** A debugger evaluation or nested file operation borrows the current
   * machine. Preserve the caller's packet through any allocations or exit. */
  private nested<T>(perform: () => T): T {
    const previous = this.result;
    const release = this.world.heap.roots(() => previous);
    this.result = [];
    try { return perform(); }
    finally { this.result = previous; release(); }
  }

  private receive(values: Word[], print: boolean) {
    this.result = values;
    if (print) this.machine.call(this.world.cl('PRINT'), [values[0] ?? this.world.nil]);
  }

  /** Read only after the preceding top-level form has taken effect. */
  private read(source: string | Word, file: string, mode?: FileMode, print = false) {
    const input = typeof source === 'string' ? this.source(source, file) : this.reading.stream(source, file);
    try {
      const read = () => tk.stage('cl.read', () => input.read());
      for (let form = read(); form; form = read()) {
        this.result = [];
        const values = this.process(form, new Environment(), mode);
        if (!mode) this.receive(values, print);
        else if (print) this.streams.write(this.streams.output(), '; Compiled ' + file + ':' + form.start + '\n');
      }
    } finally {
      input.close();
    }
  }

  private process(input: Occurrence, env: Environment, mode?: FileMode): Word[] {
    const { world, macros, machine } = this;
    const { heap, nil } = world;
    return heap.scope(keep => {
      const syntax = new Syntax(world, keep);
      const expansion = new Expansion(syntax, macros);
      const form = tk.stage('cl.expand-head', () => expansion.head(input, env));
      const group = (forms: readonly Occurrence[], inner: Environment, phase?: FileMode) => {
        let packet = [nil];
        for (const child of forms) packet = this.process(child, inner, phase);
        return packet;
      };

      let define = false;
      if (heap.kind(form.value) === 'pair' && !form.tail) {
        const [head, ...args] = form.children;
        const op = syntax.operator(head.value);
        switch (op) {
          case 'PROGN': return group(args, env, mode);
          case 'LOCALLY': case 'MACROLET': case 'SYMBOL-MACROLET': {
            const info = declarations(expansion, op === 'LOCALLY' ? args : args.slice(1));
            const outer = op === 'LOCALLY' ? env : expansion.scope(op, args[0], env, info.specials);
            return group(info.forms, outer.body(info), mode);
          }
          case 'EVAL-WHEN': {
            const { compile, load, execute } = situations(syntax, args[0].value);
            if (!mode) return execute ? group(args.slice(1), env) : [nil];
            const alsoNow = compile || (execute && mode.alsoNow);
            if (load) return group(args.slice(1), env, { ...mode, alsoNow });
            if (alsoNow) mode.status.compileOnly = true;
            return alsoNow ? group(args.slice(1), env) : [nil];
          }
          case '%DEFVAR': case '%DEFPARAMETER':
            if (mode) world.symbol(args[0].value).special = true;
            break;
        }
        define = head.value === macros.definition || head.value === macros.declaim;
      }

      // File initializers precede their consumer, including across nested
      // sites. A form requested in both phases must use live results now
      // without serializing them into the target file.
      const execute = !mode || mode.alsoNow || define;
      let live: Map<Word, Word> | undefined;
      const sites = new Map<Word, LoadForms>();
      const initialize = (body: Occurrence, readOnly: boolean, now = execute): Word => {
        const init = bytecodeCompiler(world, body, { env: new Environment(), expansion,
          initialize: (form, flag) => initialize(form, flag, now) });
        if (!mode) return keep(machine.run(init, this.backend)[0] ?? nil);
        const key = syntax.fresh('LOAD-TIME-VALUE');
        sites.set(key, { create: snapshot(init), readOnly });
        if (now) {
          const value = keep(run(init)[0] ?? nil);
          (live ??= new Map()).set(key, value);
        }
        return key;
      };
      const run = (graph: ReturnType<typeof bytecodeCompiler>): Word[] => {
        graph.get('core'); // resolution can populate live
        if (!live) return machine.run(graph, this.backend);
        const values = live;
        return machine.run(link(snapshot(graph), key => values.get(key) ?? key), this.backend);
      };
      const graph = bytecodeCompiler(world, form, { env, expansion, examined: true, initialize });
      if (mode) mode.builder.add(graph, word => {
        const site = sites.get(word);
        if (site || !this.customLiteral(word)) return site;
        const forms = macros.invoke(world.cl('MAKE-LOAD-FORM'), word, { env, span: form }, true);
        const create = keep(forms[0] ?? nil), fill = keep(forms[1] ?? nil);
        // The temporary environment handle is valid only inside the method.
        // Generated programs have null lexical scope and run only on load.
        const compile = (value: Word) => snapshot(bytecodeCompiler(world, occurrence(world, value, form), {
          env: new Environment(), expansion, initialize: (body, flag) => initialize(body, flag, false),
        }));
        return { create: compile(create), initialize: fill === nil ? undefined : compile(fill) };
      });
      return execute ? run(graph) : [];
    });
  }

  evaluate(source: string | Occurrence, file = '<string>'): readonly Word[] {
    return this.submit(() => {
      if (typeof source === 'string') this.read(source, file);
      else this.result = this.process(source, new Environment());
      return this.result.slice();
    });
  }
  private fileScope<T>(op: 'LOAD' | 'COMPILE-FILE', file: FileContext | undefined, body: () => T): T {
    const { world: w, machine: m } = this;
    const pkg = w.cl('*PACKAGE*'), table = w.cl('*READTABLE*');
    return m.withBinding(pkg, m.value(pkg), () =>
      m.withBinding(table, m.value(table), () =>
        m.withBinding(w.cl('*' + op + '-PATHNAME*'), file?.path ?? w.nil, () =>
          m.withBinding(w.cl('*' + op + '-TRUENAME*'), file?.truename ?? w.nil, body))));
  }
  private compileSource(source: string, file: string, print = false) {
    const builder = new UnitBuilder(this.world, file), status = { compileOnly: false };
    this.read(source, file, { builder, alsoNow: false, status }, print);
    return { unit: builder.finish(), compileOnly: status.compileOnly };
  }
  private install(file: CompiledFile, print = false) {
    file.instantiate(this.world, graph => {
      this.receive(this.machine.run(graph, this.backend), print);
      return this.result;
    });
  }

  compile(source: string, file = '<string>'): CompiledFile {
    return this.submit(() => this.fileScope('COMPILE-FILE', undefined, () => this.compileSource(source, file).unit));
  }
  load(file: CompiledFile): readonly Word[] {
    return this.submit(() => this.fileScope('LOAD', undefined, () => {
      this.install(file);
      return this.result.slice();
    }));
  }
}

let prepared: ReturnType<typeof prepareLibrary> | undefined;

function standardLibrary() {
  if (!prepared) {
    const compiler = new KernelSession();
    try { prepared = prepareLibrary(compiler, startupModules); }
    finally { compiler.close(); }
  }
  return prepared;
}

// Only restore() constructs this startup request. Decode the byte envelope
// before preparing any host services. Never prepare the source library on
// the image path, even for passive describe() in a fresh process.
class Resume {
  readonly world: World;
  readonly data: unknown[];
  readonly configure?: (session: Session) => void;
  readonly identity?: string;
  constructor(world: World, data: unknown[], configure?: (session: Session) => void, identity?: string) {
    this.world = world;
    this.data = data;
    this.configure = configure;
    this.identity = identity;
  }
}

export function restore(bytes: Uint8Array, configure?: (session: Session) => void,
    limits?: ArtifactLimits, world = new World()) {
  return resume(bytes, configure, limits, world);
}

/** @internal A feedback owner supplies the digest of its own private bytes. */
export function resume(bytes: Uint8Array, configure?: (session: Session) => void,
    limits?: ArtifactLimits, world = new World(), identity?: string) {
  return new Session(new Resume(world, readImage(bytes, limits), configure, identity));
}

/** Prepare source once. Every target owns its functions, cells and literals. */
export class Session extends KernelSession {
  private readonly initialized: ReturnType<typeof restoreImage> = { entry: undefined, library: [] };

  constructor(input: World | Resume = new World()) {
    super(input instanceof Resume ? input.world : input);
    try {
      if (input instanceof Resume) {
        this.initialized = this.submit(() => {
          input.configure?.(this);
          return restoreImage(this.runtime(), input.data, input.identity);
        });
      } else {
        const files = standardLibrary();
        for (const { unit } of files) this.load(unit);
        this.initialized = { entry: undefined, library: files.map(({ unit }) => unit.describe()) };
      }
      this.runtime().conditions.prepareStorage();
    } catch (error) {
      this.close();
      throw error;
    }
  }

  /** Configure a reusable export. Only save() visits the current world. */
  image() {
    return new Image(entry => this.submit(() => saveImage(this.runtime(), this.initialized.library, entry)),
      this.initialized.entry);
  }

  /** Invoke the stored name in the current world, observing any redefinition. */
  start(...args: Word[]): readonly Word[] {
    return this.call(entryPoint(this.runtime().machine, this.initialized.entry), ...args);
  }

  override describe() {
    return { ...super.describe(), library: describeLibrary(this.initialized.library) };
  }
}
