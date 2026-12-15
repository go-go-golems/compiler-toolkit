// Optional compiler extension. Only this development example and its tests
// depend on the matcher and the Datalog compiler.
import { datalog } from '@go-go-golems/ctk-datalog';
import { match } from '@go-go-golems/ctk-match';
import type { Bindings } from '@go-go-golems/ctk-match';
import type { Code, Instruction, Program, hm } from '@go-go-golems/ctk-hm';

// The decoder projects just the operand relevant to control flow and locals.
// Make extending the VM require classifying every new opcode.
const fields = {
  local: true, bind: true, unless: true, jump: true,
  literal: false, capture: false, closure: false, call: false, return: false,
  fst: false, snd: false, '+': false, '==': false, pair: false,
} satisfies Record<Instruction['op'], boolean>;
const op = match.variant('Opcode');
for (const [name, operand] of Object.entries(fields)) {
  if (operand) op.ctor(name, match.i32);
  else op.ctor(name);
}

const decoder = match.compiler(match.cases('Frame effects').inputs(op)
  .row('read', p => [p.ctor('local', p.bind('n'))])
  .row('write', p => [p.ctor('bind', p.bind('n'))])
  .row('branch', p => [p.ctor('unless', p.bind('n'))])
  .row('jump', p => [p.ctor('jump', p.bind('n'))])
  .row('stop', p => [p.ctor('return')])
  .row('step', p => [p.or(p.ctor('literal'), p.ctor('capture'), p.ctor('closure'), p.ctor('call'),
    p.ctor('fst'), p.ctor('snd'), p.ctor('+'), p.ctor('=='), p.ctor('pair'))]));

const flow = datalog.compiler(`
  needed(P,S) :- reads(P,S).
  needed(P,S) :- edge(P,Q), needed(Q,S).
  across(X,Y) :- writes(P,X), edge(P,Q), needed(Q,Y).
`, s => s.input('reads',2).input('writes',2).input('edge',2));

// Input is the fresh output of convert(), before any physical slot reuse.
// Each local has one definition and every edge goes forward. When assigning
// X, only earlier slots can already occupy a location. For those slots,
// reachable reads are live reads because no later instruction redefines them.
function allocate(code: Code) {
  const facts = datalog.open(flow.get('program'));
  const decisions = decoder.get('decision');
  facts.apply(b => {
    code.instructions.forEach((i, pc) => {
      const at = BigInt(pc);
      const next = () => { b.insert('edge',at,at+1n); };
      const operand = 'to' in i ? i.to : 'index' in i ? i.index : undefined;
      const subject = fields[i.op] ? match.value(i.op, operand!) : match.value(i.op);
      const n = (args: Bindings) => BigInt(args.n as number);
      const result = decisions.run<void>([subject], {
        read(args) { b.insert('reads',at,n(args)); next(); },
        write(args) { b.insert('writes',at,n(args)); next(); },
        jump(args) { b.insert('edge',at,n(args)); },
        branch(args) { b.insert('edge',at,n(args)); next(); },
        stop() {},
        step: next,
      });
      if (!result.matched) throw Error('unclassified instruction ' + i.op);
    });
  });

  const across = new Map<number, number[]>();
  for (const [x,y] of facts.relation('across').rows()) {
    const slot = Number(x);
    const others = across.get(slot) ?? [];
    others.push(Number(y));
    across.set(slot,others);
  }

  // Slot 0 is the argument and slot 1 is the recursive closure. Keep that ABI.
  const slots = new Map<number, number>([[0,0],[1,1]]);
  const instructions = code.instructions.map(i => {
    if (i.op === 'bind') {
      const occupied = new Set((across.get(i.index) ?? []).map(x => slots.get(x)));
      let color = 2;
      while (occupied.has(color)) color++;
      slots.set(i.index,color);
    }
    return i.op === 'local' || i.op === 'bind' ? { ...i, index: slots.get(i.index)! } : i;
  });
  const frame = { name: code.name, before: slots.size - 2, after: new Set(slots.values()).size - 2,
    needed: facts.relation('needed').size };
  return { code: { ...code, instructions }, frame };
}

export function withSlots(graph: ReturnType<typeof hm.compiler>) {
  const extended = graph.node('allocation', ['closures'], original => {
    const entry = allocate(original.entry);
    const functions = original.functions.map(allocate);
    const program: Program = { ...original, entry: entry.code, functions: functions.map(f => f.code) };
    return { program, frames: [entry,...functions].map(f => f.frame) };
  });
  extended.stages().get('allocation').output('Local slots')
    .doc({ summary: 'Reuse frame locations after their last reachable read.' });
  return extended;
}

export { decoder };
