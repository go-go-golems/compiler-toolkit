import { integer } from './bounds.ts';
import type { Word } from './heap.ts';
import { unpack } from './list.ts';
import type { Streams } from './streams.ts';

export function installInspection(io: Streams, show: (word: Word) => string) {
  const { world: w, machine: m } = io, { heap: h, nil, t } = w;
  const line = (text: string) => io.write(io.output(), text + '\n');
  m.define('ROOM', [0, 1], ([detail]) => {
    const heap = h.describe();
    line(`Heap: ${heap.usedWords} / ${heap.capacityWords} words occupied by ${heap.objects} objects`);
    if (detail !== nil) {
      line(`GC: ${heap.collections} collections, ${heap.reclaimedWords} words reclaimed, ${heap.movedWords} words moved`);
      line(`Allocation: ${heap.allocations} objects, ${heap.maxWords} word limit`);
    }
    if (detail === t) {
      const vm = m.describe(), ns = w.describe();
      line(`Names: ${ns.packages} packages, ${ns.symbols} symbols (${ns.withoutHome} without a home)`);
      line(`Code: ${vm.programs} programs, ${vm.primitives} host functions, ${vm.native.liveBytes} native bytes`);
    }
    return [nil];
  });

  m.define('DISASSEMBLE', 1, ([designator]) => h.scope(keep => {
    const kind = h.kind(designator);
    const fn = kind === 'closure' ? designator :
      kind === 'pair' && h.get(designator, 0) === w.cl('LAMBDA')
        ? keep(m.call(w.cl('COMPILE'), [nil, designator])[0])
        : keep(m.call(w.cl('FDEFINITION'), [designator])[0]);
    const body = m.functionCode(fn);
    const name = m.functionInfo(fn).name ?? (kind === 'symbol' ? designator : undefined);
    const heading = name === undefined ? '<anonymous>' : show(name);
    if (!body) {
      line('Host function ' + heading);
      return [nil];
    }
    const { code, program } = body;
    const binding = (id: number) => id + '=' + show(program.bindings[id].name);
    line('Verified bytecode ' + heading);
    line('  required [' + code.required.map(binding).join(', ') + '] captures [' + code.captures.map(binding).join(', ') + ']');
    code.instructions.forEach((ins, pc) => {
      const { op, span, ...args } = ins;
      const operands = Object.entries(args).map(([key, value]) =>
        key + '=' + (typeof value === 'bigint' ? show(value) : String(value)));
      if (ins.op === 'literal') operands.push(show(program.literals[ins.index]));
      line('  ' + [pc, op, ...operands].join(' ') + '  ; ' + span.file + ':' + span.start + '-' + span.end);
    });
    return [nil];
  }));

  // INSPECT reads data from the dynamic query stream. Reuse the normal
  // accessor and SETF function for each field. The path may contain cycles.
  const help = 'Inspect fields with :car :cdr :value :function, row-major index, or (:slot name).\n' +
    'Use (:set field datum) to edit, :up to return, ? for help, :quit to finish.\n';
  const name = (x: Word) => h.kind(x) === 'symbol' ? w.symbol(x).name : '';
  function place(obj: Word, field: Word): [Word, Word[]] | undefined {
    if (integer(h.kind(field))) return [w.cl('ROW-MAJOR-AREF'), [obj, field]];
    if (h.kind(field) === 'pair') {
      const args = unpack(w, field);
      if (args.length === 2 && name(args[0]) === 'SLOT') return [w.cl('SLOT-VALUE'), [obj, args[1]]];
    }
    switch (name(field)) {
      case 'CAR': case 'CDR': return [w.cl(name(field)), [obj]];
      case 'FUNCTION': return [w.cl('SYMBOL-FUNCTION'), [obj]];
      case 'VALUE': return [w.cl('SYMBOL-VALUE'), [obj]];
    }
  }
  m.define('INSPECT', 1, ([root]) => {
    const stream = m.value(w.cl('*QUERY-IO*')), path = [root];
    const release = h.roots(() => [stream, ...path]);
    try {
      io.write(stream, help);
      while (path.length) {
        const obj = path[path.length - 1];
        m.call(w.cl('DESCRIBE'), [obj, stream]);
        io.write(stream, 'inspect> ');
        io.finish(stream);
        const command = m.withBinding(w.cl('*READ-EVAL*'), nil, () => m.call(w.cl('READ'), [stream, nil, nil])[0]);
        if (command === nil || name(command) === 'QUIT') break;
        if (name(command) === 'UP') { path.pop(); continue; }
        h.scope(keep => {
          keep(command);
          const edit = h.kind(command) === 'pair' && name(h.get(command, 0)) === 'SET' ? unpack(w, command) : undefined;
          const target = edit ? edit.length === 3 && place(obj, edit[1]) : place(obj, command);
          if (!target) { io.write(stream, help); return; }
          const [fn, args] = target;
          if (edit) m.call(w.setter(fn), [edit[2], ...args]);
          else path.push(m.call(fn, args)[0] ?? nil);
        });
      }
      io.write(stream, '\n');
      return [nil];
    } finally { release(); }
  });
}
