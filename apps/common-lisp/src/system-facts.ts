import { createHash, randomUUID } from 'node:crypto';
import { coordinates, type FileSystem } from './world/files.ts';
import { publish, readBytes } from './world/file-loader.ts';
import { parse } from './world/pathnames.ts';
import { fileRuntime } from './world/unit-wire.ts';

export function digest(input: string | Uint8Array) {
  return createHash('sha256').update(input).digest('hex');
}

/** All source and object access is relative to the Session's provider.
 * Use the same physical pathname rules as CL:OPEN. */
export function bytes(fs: FileSystem, path: string) {
  const file = fs.open(coordinates(parse(path)), { input: true, output: false, exists: null, missing: null });
  if (!file) return;
  try { return readBytes(file); }
  finally { file.close(false); }
}

export type Action = {
  operation: string; component: string; input?: string; output?: string;
  dependencies: string[]; features: string[]; previous?: string; origin?: string; port?: string;
};
export type Evidence = {
  key?: string; previous?: string; cause?: string;
  inputs?: readonly (readonly [string, string | null])[];
};
type Status = Evidence & { current: boolean };
type Pending = {
  action: Action; status: Status; observed: Set<string>;
  compileOnly: boolean; object?: string; temporary?: string;
};

function field(text: string, key: string): string | undefined {
  try {
    const value = JSON.parse(text)?.[key];
    if (typeof value === 'string') return value;
  } catch { /* An incomplete record cannot validate an object. */ }
}

/** A freshness predicate for ASDF. The planner owns the action order and
 * decides whether the current image needs a load. The disk record is
 * checked against observed bytes, never used to discover input paths. */
export class SystemFacts {
  readonly files: FileSystem;
  private readonly storage: FileSystem;
  private readonly directory: string;
  private readonly policy: string;
  readonly origin = randomUUID();
  private readonly persistent: boolean;
  private readonly stack: Pending[] = [];
  private readonly objects = new Map<string, string>();

  constructor(storage: FileSystem, root: string, policy: string, persistent: boolean) {
    this.storage = storage;
    this.directory = root;
    this.policy = policy;
    this.persistent = persistent;
    // Capture reads through Lisp's provider. An undeclared dependency
    // cannot be recovered by trusting a pathname in an old manifest.
    const observe = (path: string[], query: 'read' | 'stat' | 'entries') => {
      const name = '/' + path.join('/');
      for (const { action, observed, temporary } of this.stack) {
        if (action.operation !== 'compile-op' || name === temporary) continue;
        // ASDF probes the translated destination and its parents. A
        // sibling pathname can still be a real read-time dependency.
        if (query === 'stat' && (name === action.output || action.output?.startsWith(name + '/'))) continue;
        if (query === 'stat' && action.dependencies.some(p => p.startsWith(name + '/'))) continue;
        if (query === 'entries' || !action.dependencies.includes(name)) observed.add(name);
      }
    };
    this.files = {
      open: (path, request) => {
        if (request.input) observe(path, 'read');
        const file = storage.open(path, request);
        if (!file || !request.input || request.output) return file;
        // Validate the actual open inode. A parallel publisher may have
        // replaced a pathname since planning. Its new object is never
        // assumed to be the object this plan accepted.
        const name = '/' + path.join('/');
        const hash = this.stack[this.stack.length - 1]?.status.inputs?.find(([p]) => p === name)?.[1];
        if (hash) try {
          if (digest(readBytes(file)) !== hash) throw Error('system input changed before use ' + name);
        } catch (e) { file.close(false); throw e; }
        return file;
      },
      stat(path) { observe(path, 'stat'); return storage.stat(path); },
      entries(path) { observe(path, 'entries'); return storage.entries(path); },
      mkdir: path => storage.mkdir(path), remove: path => storage.remove(path),
      rename: (from, to) => storage.rename(from, to),
      close: () => storage.close(),
    };
  }
  private managed(path: string) {
    return ('/' + coordinates(parse(path)).join('/')).startsWith(this.directory);
  }
  private hash(path: string) {
    const data = bytes(this.storage, path);
    return data ? digest(data) : null;
  }
  private manifest(action: Action, state: Evidence, sha: string, world?: string) {
    return JSON.stringify({ key: state.key, fileRuntime, policy: this.policy, port: action.port,
      features: action.features, inputs: state.inputs, object: [action.output, sha], world });
  }
  check(action: Action): Status {
    const { operation, component, input, output, features, dependencies } = action;
    if (!input || operation === 'test-op') return { current: true };
    const inputs = dependencies.map(p => [p, this.hash(p)] as const);
    const key = digest(JSON.stringify([fileRuntime, this.policy, action.port, operation, component, features, inputs, output]));
    if (operation !== 'compile-op') {
      const previous = action.previous;
      const current = !previous || previous === key;
      return { key, previous, inputs, current, cause: current ? undefined : 'installed input changed' };
    }
    if (!output || !this.managed(output)) return { key, inputs, current: false, cause: 'unmanaged output' };
    const record = bytes(this.storage, output + '.inputs');
    if (!record) return { key, inputs, current: false, cause: 'no record' };
    const text = new TextDecoder().decode(record), previous = field(text, 'key');
    const local = field(text, 'world'), object = this.hash(output);
    const cause = inputs.some(([, sha]) => !sha) ? 'missing input'
      : previous !== key ? 'inputs changed'
      : local && local !== (action.origin ?? this.origin) ? 'compile-only effects'
      : !local && !this.persistent ? 'world-local policy'
      : !object || text !== this.manifest(action, { key, inputs }, object, local) ? 'object or record changed'
      : undefined;
    if (!cause && object) this.objects.set(output, object);
    return { key, inputs, previous, current: !cause, cause };
  }
  begin(action: Action) {
    const status = this.check(action);
    for (const [path, sha] of status.inputs ?? []) {
      const planned = this.objects.get(path);
      if (planned && planned !== sha) throw Error('planned system object changed ' + path);
    }
    this.stack.push({ action, status, observed: new Set(), compileOnly: false });
  }
  compiled(input: string, compileOnly: boolean, output?: string) {
    for (const entry of this.stack) {
      if (entry.action.operation !== 'compile-op') continue;
      if (entry.action.input === input) {
        // UIOP may reserve a temporary file before invoking COMPILE-FILE
        // and rename it to ASDF's translated output after the call.
        entry.temporary = output;
        if (output) entry.observed.delete(output);
        const target = output ?? entry.action.output;
        if (target) entry.object = this.hash(target) ?? undefined;
        entry.compileOnly ||= compileOnly;
      } else entry.observed.add(input);
    }
  }
  end(ok: boolean) {
    const { action, status, observed, compileOnly, object } = this.stack.pop()!;
    const { operation, input, output } = action;
    const { key, previous, inputs } = status;
    let cause = status.cause;
    if (ok && key && input && operation === 'compile-op' && output && this.managed(output)) {
      const path = output + '.inputs';
      // Derive the record from the compiler's output, even when ASDF
      // has renamed it. Never attest a competing writer's bytes.
      if (object) {
        if (this.hash(output) !== object) throw Error('system output changed during compilation ' + output);
        for (const [path, sha] of inputs ?? []) {
          if (this.hash(path) !== sha) throw Error('system input changed during compilation ' + path);
        }
        this.objects.set(output, object);
      }
      if (observed.size || !object) {
        cause = observed.size ? 'undeclared reads ' + [...observed].join(', ') : 'unobserved compilation';
        if (this.storage.stat(coordinates(parse(path)))) this.storage.remove(coordinates(parse(path)));
      } else {
        const scope = compileOnly || !this.persistent ? action.origin ?? this.origin : undefined;
        publish(this.storage, coordinates(parse(path)), new TextEncoder().encode(this.manifest(action, status, object, scope)));
        if (compileOnly) cause = 'compile-only effects';
      }
    }
    return { operation, component: action.component, input, output, key, previous, inputs, cause };
  }
}
