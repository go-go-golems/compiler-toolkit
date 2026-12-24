// lib/openruntime.js: engine files for all lengths up to a largest one, format 2. Needs lib/runtime.js and nothing else. For Chapter 17.
const R = require('book:lib/runtime'), { EngineError } = R, NEWEST = 2;
const refuse = (why) => { throw new EngineError(why); };
const open = (file, how = {}) => R.open(file, { ...how, newest: NEWEST });
//#region context
function context(engine) {
  const { head, memory } = engine, arena = engine.next;
  engine.next += R.up(head.arena);
  R.reserve(memory, engine.next);
  const [low, high] = head.sizes.T;
  const view = (at, numbers) => new Float32Array(memory.buffer,
    R.place(at, engine, arena), numbers);
  const profiles = head.profiles.map(({ calls, ...p }) => ({ ...p,
    calls: calls.map(([k, ...args]) => {
      const f = engine.kernels[k], open = args.at(-1) === 'T';
      const a = args.filter((q) => q !== 'T')
        .map((q) => (typeof q === 'number' ? q : R.place(q, engine, arena)));
      return open ? (T) => f(...a, T) : () => f(...a);
    }) }));
  return { arena, profiles, run(rows, T) {
    if (!(T >= low && T <= high))
      refuse(`T = ${T} is outside ${low} to ${high}`);
    const p = profiles.find((q) => T <= q.upTo);
    view(p.input, T * head.input.shape[1]).set(rows);
    for (const call of p.calls) call(T);
    return view(p.output, T * head.output.shape[1]).slice();
  } };
}
//#endregion
module.exports = { open, context, NEWEST };
