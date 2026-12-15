import type { MacroRuntime } from './expand.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import type { Syntax } from './syntax.ts';

/** Evaluate the acquiring form once. A hidden binding keeps the resource
 * independent of the declaration, dynamic binding or assignment of VAR. */
export function installStreamMacros(macros: MacroRuntime) {
  const { world: w } = macros, { nil, t } = w;
  function managed(s: Syntax, name: Word, initial: Word, body: Word[],
    after?: (resource: Word, result: Word) => Word) {
    const resource = s.fresh('STREAM'), abort = s.fresh('ABORT');
    const result = s.call('LET', s.list(s.list(name, resource)), ...body);
    const protectedForm = s.call('MULTIPLE-VALUE-PROG1', after ? after(resource, result) : result,
      s.call('SETQ', abort, nil));
    const cleanup = s.call('IF', resource, s.call('CLOSE', resource, w.keyword('ABORT'), abort));
    return s.call('LET', s.list(s.list(resource, initial), s.list(abort, t)),
      s.call('UNWIND-PROTECT', protectedForm, cleanup));
  }

  for (const op of ['WITH-OPEN-FILE', 'WITH-OPEN-STREAM']) {
    macros.macro(op, (s, [spec, ...body]) => {
      const [name, ...args] = s.items(spec);
      if (!args.length || (op === 'WITH-OPEN-STREAM' && args.length !== 1)) fault('invalid ' + op + ' binding');
      return managed(s, name, op === 'WITH-OPEN-STREAM' ? args[0] : s.call('OPEN', ...args), body);
    });
  }

  macros.macro('WITH-INPUT-FROM-STRING', (s, [spec, ...body]) => {
    const [name, source, ...options] = s.items(spec);
    if (source === undefined || options.length % 2) fault('invalid WITH-INPUT-FROM-STRING binding');
    // :INDEX is an unevaluated SETF place. Preserve the original evaluation
    // order (including repeats) of all the other keyword value forms.
    const args = [source];
    let index: Word | undefined;
    for (let i = 0; i < options.length; i += 2) {
      if (options[i] === w.keyword('INDEX')) index ??= options[i + 1];
      else args.push(options[i], options[i + 1]);
    }
    return managed(s, name, s.internal('INPUT-STRING-STREAM', ...args), body, (stream, result) =>
      index === undefined ? result : s.call('MULTIPLE-VALUE-PROG1', result,
        s.call('SETF', index, s.internal('INPUT-INDEX', stream))));
  });

  macros.macro('WITH-OUTPUT-TO-STRING', (s, [spec, ...body]) => {
    const [name, buffer = nil, ...args] = s.items(spec);
    if (name === undefined || args.length % 2) fault('invalid WITH-OUTPUT-TO-STRING binding');
    if (buffer !== nil) return managed(s, name, s.internal('APPEND-STRING-STREAM', buffer, ...args), body);
    return managed(s, name, s.call('MAKE-STRING-OUTPUT-STREAM', ...args), body, (stream, result) =>
      s.call('PROGN', result, s.call('GET-OUTPUT-STREAM-STRING', stream)));
  });
}
