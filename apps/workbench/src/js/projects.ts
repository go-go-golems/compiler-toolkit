import { emptySpec } from '@go-go-golems/ctk-workbench';
import type { BuiltinProject, ProjectSpec } from '@go-go-golems/ctk-workbench';

export const modes = {
  body: 'Function body · return a result from the entry file',
  script: 'Script · use script scope and disallow a top-level return',
  modules: 'Modules · link imports against project files and show entry exports',
};

export function blankJSProject(id: string): ProjectSpec {
  const p = emptySpec(id);
  p.compile = { target: 'bytecode', sources: ['main.js'], trace: ['*'], options: { mode: 'body' } };
  p.run.kind = 'ign';
  return p;
}

function example(id: string, title: string, about: string, files: Record<string, string>, mode: keyof typeof modes, fn: string): BuiltinProject {
  const spec = blankJSProject(id);
  Object.assign(spec, { title, about, group: 'JavaScript', licence: 'MIT', focus: { file: 'main.js', fn } });
  spec.compile.options.mode = mode;
  return {
    spec,
    size: { files: Object.keys(files).length, bytes: Object.values(files).reduce((n, t) => n + t.length, 0) },
    files: async () => ({ ...files }),
  };
}

export const examples = [
  example('twice', 'Twice', 'Compile a function body, inspect the addition and run it to get 42.', {
    'main.js': 'function twice(x) {\n  return x + x\n}\nreturn twice(21)\n',
  }, 'body', 'twice'),
  example('modules', 'Linked modules', 'Follow an imported function across two files. The entry exports total = 42.', {
    'main.js': 'import { add } from "./math.js"\nexport const total = add(20, 22)\n',
    'math.js': 'export function add(a, b) {\n  return a + b\n}\n',
  }, 'modules', 'main.js:main'),
];
