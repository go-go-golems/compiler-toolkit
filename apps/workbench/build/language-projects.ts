import { readFileSync } from 'node:fs';
import { both, either, eq, fresh, v } from '@go-go-golems/ctk-minikanren';
import { languageProject } from '../src/languages/projects.ts';

export function gatherLanguages() {
  const json = (x: unknown) => JSON.stringify(x, null, 2) + '\n';
  function example(id: string, title: string, file: string, text: string, about: string, help: string, extra: Record<string, string> = {}) {
    const spec = languageProject(id, id, file);
    Object.assign(spec, { title, group: 'Language laboratory', about, licence: 'MIT' });
    const files: Record<string, string> = { [file]: text, ...extra, 'README.md': `# ${title}\n\n${about}\n\n${help}\n\n[Edit ${file}](file:${file}). Use trusted inputs. Each Run starts a separate worker. Stop terminates that worker.\n` };
    return { spec, files, size: { files: Object.keys(files).length, bytes: Object.values(files).reduce((n, f) => n + Buffer.byteLength(f), 0) } };
  }
  const x = v('x'), answer = v('answer');
  const corpus = (name: string) => readFileSync(new URL('../../tensor/corpus/' + name, import.meta.url), 'utf8');
  const matrix = (r: number, c: number) => ({ shape: [r, c], data: Array.from({ length: r * c }, (_, i) => (i % 5) - 2) });
  return [
    example('tix', 'Tix · attention to CUDA', 'main.tix', corpus('attention.tix'),
      'Follow scaled dot-product attention from index notation to fused and tiled CUDA kernels.',
      'Open IR and step from tix through kernels · unfused, fused and tiled. Edit passes in [run.json](file:run.json): inline, split-sum, contract, split-k:W, split-max:W. Run evaluates the program in binary32, which is the result every kernel must reproduce. This page does not run CUDA.',
      { 'run.json': json({ passes: ['inline'], inputs: { q: matrix(2, 4), k: matrix(3, 4), v: matrix(3, 2) } }) }),
    example('tactics', 'Tactics · time matrix kernels here', 'problem.json', json({ M: 64, K: 64, N: 64, samples: 5 }),
      'Generate up to seven kernels for one matrix product, then time each on this machine.',
      'Compile, then step through the candidates in IR. Run compiles each to WebAssembly SIMD and times it. Try 1 x 784 x 128, 64 x 256 x 4, 8 x 512 x 512 and 512 x 64 x 3. The winner changes with the shape. Run the third shape several times: it can also change between runs.'),
    example('scheme', 'Scheme · closure capture', 'main.scm',
      '(define (adder x) (lambda (y) (+ x y)))\n((adder 40) 2)\n',
      'Follow a captured binding through direct and checked lowering.',
      'Select Checked Mid to inspect L0 through L3 in Core. Both routes evaluate this closed program to 42. The Mid interpreter decodes the result before dropping its memory. No host files are supplied.'),
    example('common-lisp', 'Common Lisp · multiple values', 'main.lisp',
      '(let ((x 21)) (values (+ x x) :ok x))\n',
      'Observe all three returned values, including the keyword.',
      'Inspect Layout, then select a Mid function. Run invokes the nullary entry and decodes its values and special variables against the same memory. The example returns 42, :OK and 21.'),
    example('elixir', 'Elixir · pattern decisions', 'quoted.json',
      json(JSON.parse(readFileSync(new URL('../../elixir/examples/demo.json', import.meta.url), 'utf8'))),
      'Compare the decision graph, Ex evaluator and generated Mid.',
      'The input is normalized JSON from the Elixir parser. No parser runs in the browser. Change [call.json](file:call.json) to choose an exported function and encoded arguments. inc/1 on 41 produces the integer 42. Select Elixir Mid to inspect heap statistics and compare specialization.',
      { 'call.json': json({ entry: 'inc', args: [['integer', '41']] }) }),
    example('halide', 'Halide · image schedules', 'filter.json',
      json({ shape: { width: 3, height: 3 }, schedule: { kind: 'rolling' }, kernel: { horizontal: [1,1,1], vertical: [1,1,1] }, pixels: Array.from({ length: 25 }, (_, i) => i + 1) }),
      'Run a 3 by 3 sum with a one-pixel halo.',
      'Compare inline, root, rolling and strip placement. For strip, set rows to the band height. Loop plan reports geometry without evaluating pixels. Serial filter counts evaluations. Mid runs the generated WASI command via WebAssembly. Both return nine pixels, starting with 63.'),
    example('minikanren', 'miniKanren · bounded search', 'query.json',
      json({ names: ['answer'], body: fresh(['x'], both(either(eq(x, 'red'), eq(x, 'blue')), eq(answer, x))), limit: 2, maxSteps: 12 }),
      'Trace two answers through the checked and specialized search plans.',
      'Edit the structured goal, named relations, answer bound and step budget. The two branches each unify twice and accept. The budget includes the choice and leaves room to demonstrate exhaustion. A step stop is inconclusive. Run shows answers, performed work and the stop reason.'),
  ];
}
