// One diagnostic session, no process-wide observer and no timers.
// A named bytecode call and an actual host invocation are different observations.
import assert from 'node:assert/strict';

const table = () => Object.create(null);
function count(t, name) { t[name] = (t[name] ?? 0)+1; }
function empty() {
  return {frames:new WeakSet(), rows:new Map(), outside:table(), host:0, entries:0, vm:0, services:0};
}

export function observe(session) {
  const m = session.machine;
  const w = session.world, h = w.heap;
  const install = m.installPools, ordinals = new Map();
  m.installPools = function(pools, ...rest) {
    assert.equal(ordinals.size,0);
    for (const pool of pools.keys()) ordinals.set(pool,ordinals.size);
    return install.call(this,pools,...rest);
  };

  let block, current;
  const hostNames = new Map();
  for (const [key,fn] of m.installed) {
    const slot = -1-Number(h.integerValue(h.get(fn,0)));
    if (slot >= 0) hostNames.set(slot,w.symbol(key).name);
  }
  for (const [key,procedure] of m.host.entries()) {
    const name = hostNames.get(key) ?? '(host '+key+')';
    m.host[key] = function(args,fn) {
      if (block) {
        count(current?.host ?? block.outside,name);
        ++block.host;
      }
      return procedure.call(this,args,fn);
    };
  }
  const original = m.step;
  m.step = function(frame,op) {
    if (!block) return original.call(this,frame,op);
    const {id, pool, code} = frame;
    // A program belongs to one pool in this verified image. Check this
    // even when two closures enter the same lambda.
    let row = block.rows.get(code);
    if (!row) {
      const unit = m.programs.get(pool);
      assert.equal(unit.program,frame.program);
      const span = unit.core.lambdas[id].body.span;
      const root = unit.core.lambdas[0].body.span;
      row = {program:ordinals.get(pool) ?? null,id,span,root,
        name:code.name === undefined ? null : w.symbol(code.name).name,
        entries:0,vm:0,services:0,ops:table(),direct:table(),host:table()};
      block.rows.set(code,row);
    }
    assert.equal(row.program,ordinals.get(pool) ?? null);
    if (!block.frames.has(frame)) {
      block.frames.add(frame);
      ++row.entries;
      ++block.entries;
    }
    if (frame.executable) { ++row.services; ++block.services; }
    else { ++row.vm; ++block.vm; }
    count(row.ops,(frame.executable?'service/':'vm/')+op.op);
    if (op.op === 'call' && op.direct !== undefined) count(row.direct,w.symbol(op.direct).name);
    const parent = current;
    current = row;
    try { return original.call(this,frame,op); }
    finally { current = parent; }
  };
  // First boundary follows the primer. No profiling in restore, activation
  // or setup. A detached snapshot has no handles, frame objects or code.
  return () => {
    assert(!current);
    const result = block && {rows:[...block.rows.values()],outside:block.outside,
      programs:ordinals.size,host:block.host,entries:block.entries,vm:block.vm,services:block.services};
    block = empty();
    return result;
  };
}
