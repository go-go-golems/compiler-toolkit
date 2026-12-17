import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { Label, MidControl } from '@go-go-golems/ctk-mid';
import { header } from './native-abi.ts';
import { inline } from './native-arithmetic.ts';
import { attempts } from './native-loop.ts';
import { record, type StackPlan } from './native-stack.ts';
import type { World } from './world.ts';

/** Enter at a verified definition. A constant-offset cell is global to the
 * invocation. A variable base is the masked byte offset of one frame in the
 * private range. The push check below prevents wrapping to a live caller. */
export function emitStack(b: AnyBuilder, c: MidControl, plan: StackPlan, world: World, ordinary: Label) {
  const { layout: l, bodies } = plan;
  const { members, stride, capacity, first, packetSize } = l;
  const word = (n: number | bigint) => b['i64.const'](BigInt(n));
  const int = (n: number) => b['i32.const'](n);
  const zero = word(0), one = word(1), nil = word(world.nil);
  const size = stride * 8, mask = (capacity - 1) * size;
  const at = (n: number) => ({ align: 3, offset: n * 8 });
  const get = (n: number) => b['i64.load'](int(0), at(n));
  const set = (n: number, v: V) => b['i64.store'](int(0), v, at(n));
  const inc = (n: number) => set(n, b['i64.add'](get(n), one));
  const depth = (sp: V) => b['i64.extend_i32_u'](b['i32.shr_u'](sp, int(Math.log2(size))));
  const addr = (sp: V) => b['i32.and'](sp, int(mask));
  const read = (sp: V, n: number) => b['i64.load'](addr(sp), at(first + n));
  const write = (sp: V, n: number, v: V) => b['i64.store'](addr(sp), v, at(first + n));
  const cell = (name: bigint) => get(l.cells.get(name)!);
  const original = (name: bigint) => b['i64.eq'](get(l.cells.get(name)! + 1), one);
  const packet = (d: number) => l.packets + d * packetSize;
  const truth = (test: V) => b.select(word(world.t), nil, test);
  const publish = c.label('publishStack', ['i32', 'i64']);
  let pop: Label | undefined;
  const stops = new Map<number, { member: number; pc: number; destination: number }>();
  const pending = new Map<Label, { member: number; pc: number }>();
  const labels = members.map(() => new Map<number, Label>());
  function label(member: number, pc: number) {
    const known = labels[member].get(pc);
    if (known) return known;
    const fresh = c.label('stack' + member + '_pc' + pc + '_', ['i32']);
    labels[member].set(pc, fresh);
    pending.set(fresh, { member, pc });
    return fresh;
  }

  c.branchOut(b['i64.eqz'](get(l.enabled)), ordinary);
  // The enclosing native entry selects this body at PC zero. Its stack
  // mode is zero for ordinary, one for fresh, then one per legal return.
  const resume = c.label('resumeCall');
  c.branchOut(b['i64.ne'](get(l.enabled), one), resume);
  set(l.peak, one);
  set(l.full, zero);
  write(int(0), record.member, zero);
  c.goto(label(0, 0), int(0));

  // Walk actual reachable instructions, including branch targets and
  // verified return sites. The switch below uses the continuation number
  // fixed by this call point, independently of the selected callee.
  for (const [block, { member, pc }] of pending) {
    const [sp] = c.bind(block);
    const m = members[member], body = bodies[member], point = m.points.get(pc)!;
    const { depth: d } = point, op = body.code.instructions[pc];
    const load = (n: number) => read(sp, n);
    const store = (n: number, v: V) => write(sp, n, v);
    const primary = (index: number) => load(packet(index) + 1);
    const singleton = (index: number, value: V) => {
      store(packet(index), one);
      store(packet(index) + 1, value);
    };
    const next = () => label(member, pc + 1);
    const stop = () => c.goto(publish, sp, word(pc));
    const guard = (ok: V) => c.branchOut(b['i32.eqz'](ok), publish, sp, word(pc));
    switch (op.op) {
      case 'scope': case 'leave': break;
      case 'block':
        // The exit identity is private until a service can observe it.
        store(m.locals.get(op.id)!, nil);
        break;
      case 'literal': singleton(d, word(body.literals[op.index])); break;
      case 'argument': {
        const index = body.code.required.indexOf(op.id);
        if (index < 0 || op.pc !== undefined) throw Error('invalid native stack argument');
        singleton(d, load(record.args + index));
        break;
      }
      case 'read':
        if (point.service) { stop(); continue; }
        singleton(d, load(m.locals.get(op.id)!));
        break;
      case 'set':
        if (point.service) { stop(); continue; }
        store(m.locals.get(op.target as number)!, primary(d - 1));
        break;
      case 'bind': case 'mvBind': {
        if (op.op === 'bind' ? point.service : !body.plainBindings.has(pc)) { stop(); continue; }
        op.ids.forEach((id, i) => {
          const value = op.op === 'bind' ? primary(d - op.ids.length + i)
            : i + 1 >= packetSize ? nil : b.select(load(packet(d - 1) + 1 + i), nil,
              b['i64.gt_u'](load(packet(d - 1)), word(i)));
          store(m.locals.get(id)!, value);
        });
        break;
      }
      case 'values': {
        const dest = packet(d - op.count);
        const values = Array.from({ length: op.count }, (_, i) => primary(d - op.count + i));
        store(dest, word(op.count));
        if (!values.length) store(dest + 1, nil);
        values.forEach((x, i) => store(dest + 1 + i, x));
        break;
      }
      case 'one': store(packet(d - 1), one); break;
      case 'drop': break;
      case 'jump': inc(header.steps); c.goto(label(member, op.pc), sp); continue;
      case 'branch':
        inc(header.steps);
        b.br(b['i64.eq'](primary(d - 1), nil), label(member, op.pc).block.to(sp), next().block.to(sp));
        continue;
      case 'function': {
        const f = cell(op.name);
        c.branchOut(b['i64.eqz'](f), publish, sp, word(pc));
        singleton(d, f);
        break;
      }
      case 'call': {
        const start = d - op.count - 1, f = primary(start);
        const operator = body.operators.get(pc);
        if (operator) {
          const args = Array.from({ length: op.count }, (_, i) => primary(start + 1 + i));
          const match = b['i32.and'](b['i64.eq'](f, cell(op.direct!)), original(op.direct!));
          const result = inline(b, operator, args, truth, nil, match);
          guard(result.valid);
          singleton(start, result.value);
          inc(header.fast);
          break;
        }
        const call = point.call;
        if (!call) { stop(); continue; }
        // External completion and local return use the same successor.
        stops.set(call.continuation, { member, pc, destination: start });
        next();
        if (!call.targets.length) { stop(); continue; }
        const { indirect } = call;
        if (indirect) guard(b['i32.and'](b['i64.eq'](f, cell(op.direct!)), original(op.direct!)));
        const callee = indirect ? primary(start + 1) : f;
        const push = c.label('push', ['i64']);
        for (const index of call.targets) {
          const target = index ? cell(members[index].name!) : get(header.exit);
          const same = b['i64.eq'](callee, target);
          c.branchOut(index ? same : b['i32.and'](same, b['i64.ne'](target, zero)), push, word(index));
        }
        stop();
        const [index] = c.bind(push);
        const room = c.label('room');
        const available = b['i32.and'](b['i64.lt_u'](b['i64.add'](depth(sp), one), get(l.limit)),
          b['i64.lt_u'](get(l.calls), word(attempts)));
        c.branchOut(available, room);
        set(l.full, one);
        stop();
        c.bind(room);
        store(record.pc, word(pc));
        const child = b['i32.add'](sp, int(size));
        write(child, record.member, index);
        write(child, record.continuation, word(call.continuation));
        for (let i = Number(indirect); i < op.count; i++)
          write(child, record.args + i - Number(indirect), primary(start + 1 + i));
        const h = b['i64.add'](depth(child), one), peak = get(l.peak);
        set(l.peak, b.select(h, peak, b['i64.gt_u'](h, peak)));
        inc(l.calls);
        if (indirect) inc(l.redirects);
        inc(header.steps);
        // A direct call has a single statically verified destination. A
        // function value must match an admitted closure before dispatch.
        for (const j of call.targets.slice(1))
          c.branchOut(b['i64.eq'](index, word(j)), label(j, 0), child);
        c.goto(label(call.targets[0], 0), child);
        continue;
      }
      case 'done':
        if (capacity === 1) { stop(); continue; }
        pop ??= c.label('pop', ['i32']);
        c.branchOut(b['i32.eqz'](sp), publish, sp, word(pc));
        inc(header.steps);
        c.goto(pop, sp);
        continue;
      default:
        if (!point.service) throw Error('unhandled direct native stack operation ' + op.op);
        stop();
        continue;
    }
    inc(header.steps);
    c.goto(next(), sp);
  }

  const invalid = c.label('badReturn');
  c.bind(resume);
  const offset = b['i32.shl'](b['i32.wrap_i64'](get(l.top)), int(Math.log2(size)));
  // Run uses dense zero-based switch tables. Stops beyond an earlier
  // unconditional service are unreachable, so fill any holes explicitly.
  let sizeOfTable = 0;
  for (const id of stops.keys()) sizeOfTable = Math.max(sizeOfTable, id + 1);
  if (sizeOfTable) {
    const id = b['i64.sub'](get(l.enabled), word(2));
    c.branchOut(b['i64.ge_u'](id, word(sizeOfTable)), invalid);
    const destinations = Array.from({ length: sizeOfTable }, (_, i) => {
      const site = stops.get(i);
      return [i, site ? label(site.member, site.pc + 1).block.to(offset) : invalid.block.to()];
    });
    b.switch(b['i32.wrap_i64'](id), destinations, invalid.block.to());
  } else c.goto(invalid);

  if (pop) {
    const [child] = c.bind(pop);
    const returns = new Map<number, Label>();
    for (const index of stops.keys()) returns.set(index, c.label('returned', ['i32']));
    const table = Array.from({ length: sizeOfTable }, (_, i) =>
      [i, returns.get(i)?.block.to(child) ?? invalid.block.to()]);
    if (table.length) b.switch(b['i32.wrap_i64'](read(child, record.continuation)), table, invalid.block.to());
    else c.goto(invalid);
    for (const [id, { member, pc, destination }] of stops) {
      const [source] = c.bind(returns.get(id)!);
      const parent = b['i32.sub'](source, int(size));
      for (let i = 0; i < packetSize; i++) write(parent, packet(destination) + i, read(source, packet(0) + i));
      c.goto(label(member, pc + 1), parent);
    }
  }
  c.bind(invalid);
  set(l.top, word(-1));
  c.ret();
  const [sp, pc] = c.bind(publish);
  write(sp, record.pc, pc);
  set(l.top, depth(sp));
  c.ret();
}
