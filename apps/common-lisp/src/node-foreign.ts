import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Collection, Documented, tk } from '@go-go-golems/compiler-toolkit';
import { buildNodeAddon } from '@go-go-golems/ctk-run/native';
import { emit } from './foreign/emit.ts';
import { NativeModule } from './foreign/module.ts';
import { Binding, layout, type Layout } from './foreign/signature.ts';
export { callback, handle } from './foreign/signature.ts';
export type { Binding, Callback, Field, Handle, Input, Output, Scalar } from './foreign/signature.ts';
export type { NativeModule } from './foreign/module.ts';

function compile(pkg: string, abi: Layout, code: string, args: readonly string[]) {
  const directory = mkdtempSync(join(tmpdir(), 'ctk-lisp-'));
  try {
    const source = join(directory, 'module.c'), header = fileURLToPath(new URL('foreign/', import.meta.url));
    writeFileSync(source, code);
    const addon = buildNodeAddon(join(directory, 'module.node'), ['-std=gnu11', '-I', header, source, ...args]);
    return new NativeModule(pkg, abi, createRequire(import.meta.url)(addon));
  } finally { rmSync(directory, { recursive: true }); }
}

type Description = { package: string; functions: ReturnType<Binding['describe']>[] };

/** Host-only declarations. Configuration runs now. Only requesting the
 * module compiles C and loads native code in the Node process. */
class Library extends Documented<Description> {
  declare private readonly pkg: string;
  private readonly declarations = new Map<string, Binding>();
  private readonly view = new Collection('unknown foreign function', this.declarations, f => f.name);
  private readonly fragments: string[] = [];

  constructor(pkg: string) {
    super();
    this.pkg = pkg;
    this.doc(({ params }) => ({ summary: 'Declare trusted C operations in ' + params.package + '.' }));
  }

  source(code: string): this { this.fragments.push(code); return this; }
  bind(name: string, symbol: string, define: (binding: Binding) => void): this {
    if (this.view.has(name)) throw Error('duplicate foreign name ' + name);
    const binding = new Binding(name, symbol);
    define(binding);
    this.declarations.set(name, binding);
    return this;
  }
  functions() { return this.view; }
  describe(): Description { return { package: this.pkg, functions: this.view.describe() }; }
  protected settings() { return this.describe(); }

  /** Each plan takes a snapshot. args are trusted host compiler inputs. */
  plan(...args: string[]) {
    const source = this.fragments.join('\n'), declarations = this.view.map(b => b.snapshot());
    const g = tk.graph('cl-foreign')
      .node('abi', () => layout(declarations))
      .node('c', ['abi'], abi => emit(abi, source))
      .node('module', ['abi', 'c'], (abi, code) => compile(this.pkg, abi, code, args));
    g.stages().get('abi').doc({ summary: 'Assign one release operation and type tag per handle declaration.' });
    g.stages().get('c').doc({ summary: 'Emit Node-API entry points and C11 prototype checks.' });
    g.stages().get('module').doc({ summary: 'Build and load the reviewed addon in this Node process.' });
    return g;
  }
}

export const bindings = (pkg: string) => new Library(pkg);
