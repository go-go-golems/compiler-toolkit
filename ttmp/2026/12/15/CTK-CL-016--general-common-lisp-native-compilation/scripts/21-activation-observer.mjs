// Probe the frame boundary at 41024a4. The test-only observer is installed on
// one session's Machine. Publication precedes the shared machine operation.
import assert from 'node:assert/strict';
import { native, printer, Session } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { nativeFlow } from '../../../../../../apps/common-lisp/src/world/native-flow.ts';

for (const linked of [false, true]) {
  const session = new Session();
  let event, steps = 0;
  try {
    if (linked) session.use(native(nativeWindow).observe(next => { event = next; }));
    const prior = session.describe();
    const { machine } = session;
    const step = machine.step;
    const points = new WeakMap();
    machine.step = function(frame, op) {
      if (!points.has(frame.program)) points.set(frame.program, nativeFlow(frame.program));
      const pc = frame.pc - 1;
      assert.equal(op, frame.code.instructions[pc]);
      const point = points.get(frame.program).functions[frame.id].points.get(pc);
      if (linked) {
        assert.equal(event.pc, pc);
        assert.equal(event.id, frame.id);
        event = undefined;
      }
      assert.deepEqual(point.active, [...frame.slots.keys()]);
      assert.equal(point.depth, frame.stack.length);
      steps++;
      return step.call(this, frame, op);
    };
    const packet = session.evaluate('(let ((x 17)) (catch :go (unwind-protect (throw :go (values 8 x)) (setq x 19))))');
    const out = packet.map(v => printer(session.world).print(v));
    assert.deepEqual(out, ['8', '17']);
    assert(steps > 0);
    assert.equal(steps, linked ? session.describe().native.regions : session.describe().instructions - prior.instructions);
    console.log(JSON.stringify({ linked, steps, out }));
  } finally {
    session.close();
  }
}
