import type { MacroRuntime } from './expand.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { list, unpack } from './list.ts';
import type { Streams } from './streams.ts';
import { functionName, Syntax } from './syntax.ts';

/** TIME expands into ordinary lexical source. TRACE selects the callee in
 * the shared invocation service, leaving function and method cells intact. */
export function installTracing(macros: MacroRuntime, io: Streams, show: (value: Word) => string,
  stepper: () => ((callee: Word) => void) | undefined) {
  const { world: w, machine: m } = io, { heap: h, nil } = w;
  const output = w.cl('*TRACE-OUTPUT*');
  macros.macro('TIME', (s, forms) => {
    if (forms.length !== 1) fault('TIME requires one form');
    const wall = s.fresh('ELAPSED'), cpu = s.fresh('CPU');
    const elapsed = () => s.call('GET-INTERNAL-REAL-TIME'), runtime = () => s.call('GET-INTERNAL-RUN-TIME');
    const format = s.keep(h.string('~&Elapsed ~D us, CPU ~D us.~%'));
    return s.call('LET', s.list(s.list(wall, elapsed()), s.list(cpu, runtime())),
      s.call('UNWIND-PROTECT', forms[0],
        s.call('FORMAT', output, format, s.call('-', elapsed(), wall), s.call('-', runtime(), cpu))));
  });

  // Keep the original lexical environment, multiple values and exits. A
  // nested STEP shares the current dynamic extent, including through APPLY.
  let reporting = false;
  let stepping: ((fn: Word) => void) | undefined;
  macros.macro('STEP', (s, forms) => {
    if (forms.length !== 1) fault('STEP requires one form');
    return s.internal('STEP', s.call('FUNCTION', s.call('LAMBDA', nil, s.call('PROGN', forms[0]))));
  });
  m.install('CTK:STEP', args => {
    if (args.length !== 1) fault('STEP requires one thunk');
    const fn = args[0];
    if (reporting || stepping) return { fn, args: [] };
    stepping = stepper();
    if (!stepping) return { fn, args: [] };
    try { return m.call(fn, []); }
    finally { stepping = undefined; }
  });

  // This cell already participates in ordinary GC and image relocation.
  // Readers get a fresh list of public names, including fresh SETF forms.
  const selected = w.symbol(w.package('CTK').intern('*TRACED-FUNCTIONS*')).value;
  if (!selected.bound) selected.set(nil);
  const publicName = (s: Syntax, key: Word) => {
    const { accessor } = w.symbol(key);
    return accessor === undefined ? key : s.call('SETF', accessor);
  };
  for (const op of ['TRACE', 'UNTRACE']) {
    macros.macro(op, (s, names) => s.internal(op, ...names.map(name => s.quote(name))));
    m.define('CTK:' + op, [0], names => h.scope(keep => {
      const active = new Set(unpack(w, selected.get()));
      if (op === 'UNTRACE' && !names.length) active.clear();
      for (const name of names) {
        const key = keep(functionName(w, name));
        if (op === 'TRACE') { m.fn(key); active.add(key); }
        else active.delete(key);
      }
      if (names.length || op === 'UNTRACE') selected.set(list(h, [...active]));
      const syntax = new Syntax(w, keep);
      return [syntax.list(...Array.from(active, key => publicName(syntax, key)))];
    }));
  }

  // A Gray stream can call Lisp again while displaying either side of a
  // call. Suppress tracing only for the reporter's own dynamic extent.
  function emit(label: string, values: Word[]) {
    reporting = true;
    try { io.write(m.value(output), label + ' (' + values.map(show).join(' ') + ')\n'); }
    finally { reporting = false; }
  }
  m.observeCall = fn => {
    if (reporting || (!stepping && selected.reference === nil)) return;
    const key = selected.reference === nil ? undefined :
      unpack(w, selected.get()).find(name => w.symbol(name).function.reference === fn);
    if (!stepping && key === undefined) return;
    return args => {
      // Native guards can ask whether the call must remain observable.
      // Only an invocation reaches here. Debugger evaluation is reentrant.
      if (stepping) {
        reporting = true;
        try { stepping(fn); }
        finally { reporting = false; }
      }
      if (key === undefined) return;
      const label = h.scope(keep => show(publicName(new Syntax(w, keep), key)));
      emit('Enter ' + label, args);
      return values => emit('Return ' + label, values);
    };
  };
}
