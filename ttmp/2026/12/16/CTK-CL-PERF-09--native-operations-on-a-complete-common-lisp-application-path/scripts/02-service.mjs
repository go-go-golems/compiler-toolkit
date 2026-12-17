// Fixed, census-derived entry set. The timed process never installs the ledger.
import assert from 'node:assert/strict';
import { native, onEntry } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { serve, deploy } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs';
import { observe } from '../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/01-ledger.mjs';

const [mode, trial, choice, list] = process.argv.slice(2);
const entries = JSON.parse(list);
const chars = choice === 'chars' || choice === 'all' || choice === 'leader-all';
const reads = choice === 'all' || choice === 'leader-all';
const allow = site => {
  // Keep independent whole-loop and kernel choices out of the ablation.
  if (site.kind !== 'call') return false;
  if (site.operator === 'SCHAR' || site.operator === 'SVREF') return reads;
  if (site.operator.startsWith('CHAR')) return chars;
  return true;
};
// Explain a residual direct call with the current verified bytecode and
// detached operand shapes. Never keep a frame or Lisp word past a service.
function inspectMiss(session, event) {
  const frames = session.machine.frames;
  const frame = frames[frames.length - 1], instructions = frame.code.instructions;
  const op = instructions[event.pc];
  assert.equal(frame.pc, event.pc + 1);
  assert.equal(op.op, 'call');
  const name = session.world.symbol(op.direct).name;
  const operands = frame.stack.slice(frame.stack.length-op.count);
  return { file: event.file, start: event.start, id: event.id, entry: event.entry, pc: event.pc,
    name, kinds: operands.map(p => session.world.heap.kind(p[0] ?? session.world.nil)),
    steps: instructions.slice(event.entry, event.pc + 1).map(i =>
      i.op === 'call' && i.direct !== undefined ? session.world.symbol(i.direct).name : i.op) };
}
await serve(mode,trial,(session,engine,selected) => {
  const misses = [];
  if (choice === 'application') deploy(session,engine,selected);
  else if (choice !== 'vm') {
    assert.equal(engine,'entry');
    assert(entries.length);
    const backend = native(nativeWindow).specialize(allow);
    if (choice === 'all' && trial === 'check') backend.observe(event => {
      if (event.misses) misses.push(inspectMiss(session,event));
    });
    session.use(onEntry(backend).when(e =>
      entries.some(([file,start,id]) => e.file === file && e.start === start && e.id === id)));
  }
  if (trial === 'check') {
    const ledger = observe(session);
    return () => {
      const result = ledger();
      if (result && choice === 'all') result.guardMisses = misses.slice();
      misses.length = 0;
      return result;
    };
  }
});
