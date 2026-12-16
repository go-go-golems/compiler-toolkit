import { createHash, randomUUID } from 'node:crypto';
import { coordinates, type FileSystem } from './world/files.ts';
import { publish, readBytes } from './world/file-loader.ts';
import { parse } from './world/pathnames.ts';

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
  dependencies: string[]; features: string[]; previous?: string; origin?: string;
};
export type Evidence = {
  key?: string; previous?: string; cause?: string;
  inputs?: readonly (readonly [string, string | null])[];
};
type Status = Evidence & { current: boolean };
type Pending = {
  action: Action; status: Status; observed: Set<string>;
  compileOnly: boolean; compiled: boolean; temporary?: string;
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
        if (query === 'stat' && (name.startsWith(root) || name + '/' === root)) continue;
        if (query === 'stat' && action.dependencies.some(p => p.startsWith(name + '/'))) continue;
        if (query === 'entries' || !action.dependencies.includes(name)) observed.add(name);
      }
    };
    this.files = {
      open(path, request) { if (request.input) observe(path, 'read'); return storage.open(path, request); },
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
  private manifest(output: string, state: Evidence, world?: string) {
    return JSON.stringify({ key: state.key, policy: this.policy, inputs: state.inputs,
      object: [output, this.hash(output)], world });
  }
  check(action: Action): Status {
    const { operation, component, input, output, features, dependencies } = action;
    if (!input || operation === 'test-op') return { current: true };
    const inputs = dependencies.map(p => [p, this.hash(p)] as const);
    const key = digest(JSON.stringify([this.policy, operation, component, features, inputs, output]));
    if (operation !== 'compile-op') {
      const previous = action.previous;
      const current = !previous || previous === key;
      return { key, previous, inputs, current, cause: current ? undefined : 'installed input changed' };
    }
    if (!output || !this.managed(output)) return { key, inputs, current: false, cause: 'unmanaged output' };
    const record = bytes(this.storage, output + '.inputs');
    if (!record) return { key, inputs, current: false, cause: 'no record' };
    const text = new TextDecoder().decode(record), previous = field(text, 'key');
    const local = field(text, 'world');
    const cause = inputs.some(([, sha]) => !sha) ? 'missing input'
      : previous !== key ? 'inputs changed'
      : local && local !== (action.origin ?? this.origin) ? 'compile-only effects'
      : !local && !this.persistent ? 'world-local policy'
      : text !== this.manifest(output, { key, inputs }, local) ? 'object or record changed'
      : undefined;
    return { key, inputs, previous, current: !cause, cause };
  }
  begin(action: Action) {
    this.stack.push({ action, status: this.check(action), observed: new Set(), compileOnly: false, compiled: false });
  }
  compiled(input: string, compileOnly: boolean, output?: string) {
    for (const entry of this.stack) {
      if (entry.action.operation !== 'compile-op') continue;
      if (entry.action.input === input) {
        // UIOP may reserve a temporary file before invoking COMPILE-FILE
        // and rename it to ASDF's translated output after the call.
        entry.temporary = output;
        if (output) entry.observed.delete(output);
        entry.compiled = true;
        entry.compileOnly ||= compileOnly;
      } else entry.observed.add(input);
    }
  }
  end(ok: boolean) {
    const { action, status, observed, compileOnly, compiled } = this.stack.pop()!;
    const { operation, input, output } = action;
    const { key, previous, inputs } = status;
    let cause = status.cause;
    if (ok && key && input && operation === 'compile-op' && output && this.managed(output)) {
      const path = output + '.inputs';
      if (observed.size || !compiled) {
        cause = observed.size ? 'undeclared reads ' + [...observed].join(', ') : 'unobserved compilation';
        if (this.storage.stat(coordinates(parse(path)))) this.storage.remove(coordinates(parse(path)));
      } else {
        const scope = compileOnly || !this.persistent ? action.origin ?? this.origin : undefined;
        publish(this.storage, coordinates(parse(path)), new TextEncoder().encode(this.manifest(output, status, scope)));
        if (compileOnly) cause = 'compile-only effects';
      }
    }
    return { operation, component: action.component, input, output, key, previous, inputs, cause };
  }
}
