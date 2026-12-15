import { tk } from '@go-go-golems/compiler-toolkit';
import { splitBody } from './environment.ts';
import type { MacroRuntime } from './expand.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { lowerLoop } from './loop-lower.ts';
import { parseLoop, planLoop } from './loop-plan.ts';
import type { Syntax } from './syntax.ts';

/** This graph borrows the same Syntax scope and live arguments as a macro
 * invocation. Its plan is inspectable before any generated syntax exists. */
export function loopCompiler(s: Syntax, args: readonly Word[]) {
  const g = tk.graph('Common Lisp LOOP')
    .doc({ summary: 'Plan iteration and emit ordinary Lisp source in the current macro expansion.' })
    .node('syntax', () => args)
    .node('clauses', ['syntax'], words => parseLoop(s, words))
    .node('plan', ['clauses'], parsed => planLoop(s, parsed))
    .node('expansion', ['plan'], plan => lowerLoop(s, plan));
  g.stages().get('syntax').doc({ summary: 'Operands after LOOP, borrowed from the current world.' });
  g.stages().get('clauses').output('LoopClauses').doc({ summary: 'Nested clauses with half-open source operand ranges.' });
  g.stages().get('plan').output('LoopPlan').doc({ summary: 'Binding groups, drivers, body, accumulation targets and final forms.' });
  g.stages().get('expansion').output('Word').doc({ summary: 'Generated forms to resolve in the caller’s lexical environment.' });
  return g;
}

function expandDo(s: Syntax, [vars, end, ...body]: Word[], sequential: boolean) {
  const op = sequential ? 'DO*' : 'DO';
  if (vars === undefined || end === undefined) fault(op + ' requires bindings and a termination clause');
  const { nil, heap } = s.world;
  const [test, ...result] = s.items(end);
  if (test === undefined) fault('missing ' + op + ' termination test');
  const { declarations, start } = splitBody(s, body, false);
  const top = s.fresh('TEST'), steps: Word[] = [], bindings: Word[] = [];
  for (const binding of s.items(vars)) {
    const spec = heap.kind(binding) === 'symbol' ? [binding] : s.items(binding);
    if (!spec.length || spec.length > 3 || heap.kind(spec[0]) !== 'symbol') fault('invalid ' + op + ' binding');
    const [name, init = nil, step] = spec;
    bindings.push(s.list(name, init));
    if (step !== undefined) steps.push(name, step);
  }
  // User tags are in scope only within the documented body. The iteration
  // back edge and end test see the variables but cannot address user tags.
  const exit = s.call('RETURN-FROM', nil, s.call('PROGN', ...result));
  const loop = s.call('TAGBODY', top, s.call('IF', test, exit),
    s.call('TAGBODY', ...body.slice(start)),
    ...(steps.length ? [s.call(sequential ? 'SETQ' : 'PSETQ', ...steps)] : []),
    s.call('GO', top));
  return s.call('BLOCK', nil, s.call(sequential ? 'LET*' : 'LET', s.list(...bindings), ...declarations, loop));
}

export function installIteration(macros: MacroRuntime) {
  macros.macro('DO', (s, args) => expandDo(s, args, false));
  macros.macro('DO*', (s, args) => expandDo(s, args, true));
  macros.macro('LOOP', (s, args) => loopCompiler(s, args).get('expansion'));
}
