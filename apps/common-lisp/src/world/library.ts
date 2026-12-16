import type { KernelSession } from './session.ts';
import type { CompiledFile } from './unit.ts';

export type LibraryModule = {
  name: string; module?: string; requires: readonly string[];
  functions: readonly string[]; macros: readonly string[];
  file: string; text: string; sha256: string;
};
type Prepared = { source: LibraryModule; unit: CompiledFile };

/** Consume an authored order. Ordinary calls can refer to later definitions.
 * Only dependencies needed during compilation and loading go in requires. */
export function prepareLibrary(compiler: KernelSession, modules: readonly LibraryModule[]) {
  const definitions = new Set<string>(), ready = new Set<string>();
  const files: Prepared[] = [];
  for (const source of modules) {
    if (ready.has(source.name)) throw Error('duplicate library module ' + source.name);
    for (const required of source.requires)
      if (!ready.has(required)) throw Error(source.file + ' requires earlier module ' + required);
    const unit = compiler.compile(source.text, source.file);
    compiler.load(unit);
    for (const role of ['function', 'macro'] as const) {
      for (const name of source[role === 'function' ? 'functions' : 'macros']) {
        if (definitions.has(name)) throw Error('duplicate library definition ' + name);
        if (!compiler.world.symbol(compiler.world.cl(name))[role].bound)
          throw Error(source.file + ' did not install ' + role + ' ' + name);
        definitions.add(name);
      }
    }
    ready.add(source.name);
    files.push({ source, unit });
  }
  return files;
}

/** Keep the shared artifacts private. Consumers can mutate these summaries
 * without changing future sessions or triggering compilation. */
export function describeLibrary(files: readonly Prepared[]) {
  return files.map(({ source, unit }) => ({
    ...unit.describe(), name: source.name, sha256: source.sha256, requires: [...source.requires],
    functions: [...source.functions], macros: [...source.macros],
  }));
}
