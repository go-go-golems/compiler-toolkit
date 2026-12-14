import { tk } from '@go-go-golems/compiler-toolkit';
import { parse } from './parse.ts';
import { resolve } from './resolve.ts';
import { infer } from './infer.ts';
import { elaborate, verify } from './core.ts';
import { specialize } from './specialize.ts';
import { convert } from './closures.ts';
import { run } from './execute.ts';
import { int, bool, arrow, pair, display, type Type } from './types.ts';

export type { Expr, Span } from './parse.ts';
export type { Type, Scheme } from './types.ts';
export type { Inferred } from './infer.ts';
export type { Core } from './core.ts';
export type { Instances, Term, FunctionBody } from './specialize.ts';
export type { Program, Instruction, Code } from './closures.ts';
export type { Result, RunOptions } from './execute.ts';

function compiler(source: string) {
  const g = tk.graph('Hindley-Milner')
    .doc({ summary: 'Infer a pure functional program, specialize its functions and compile closures.' })
    .node('source', () => source)
    .node('entry', (): Type | undefined => undefined)
    .node('syntax', ['source'], parse)
    .node('resolved', ['syntax'], resolve)
    .node('inferred', ['resolved'], infer)
    .node('schemes', ['inferred'], p => p.schemes)
    .node('core', ['inferred'], elaborate)
    .node('instances', ['core','entry'], specialize)
    .node('closures', ['instances'], convert);
  const stages = g.stages();
  stages.get('source').doc({ summary: 'A closed HM expression.', examples: ['let id = fun x -> x in (id 42, id true)'] });
  stages.get('entry').doc({ summary: 'Choose a ground instance of the result.', examples: ["g.set('entry', hm.arrow(hm.int, hm.int))"] });
  stages.get('syntax').output('Syntax').doc({ summary: 'Parse with UTF-16 offsets and postorder identities.' });
  stages.get('resolved').output('Bindings').doc({ summary: 'Connect every occurrence to its lexical binder.' });
  stages.get('inferred').output('Inference').doc({ summary: 'Inspect solved types, fresh arguments and solver work.' });
  stages.get('schemes').output('Principal types').doc({ summary: 'Read result and binder schemes before specialization.' });
  stages.get('core').output('Core').doc(({ revision }) => ({
    summary: 'Verify type applications against explicit quantifiers.',
    detail: revision === undefined ? undefined : 'Look up use IDs in Core for revision ' + revision,
  }));
  stages.get('instances').output('Specializations').doc({ summary: 'Inspect concrete function bodies and shared initializers.' });
  stages.get('closures').output('Closure program').doc({ summary: 'Inspect bytecode and capture layouts without executing the entry.' });
  return g;
}

export const hm = { compiler, int, bool, arrow, pair, display, verify, run };
