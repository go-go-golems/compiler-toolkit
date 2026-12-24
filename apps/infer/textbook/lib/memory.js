// lib/memory.js: one piece of memory for everything that is computed. When does each block live, and where does it go?
// A block is { bytes, kind, … } and a call { uses: [block, …], writes }; see lib/program.js.
//#region lifetimes
// for every block: the first and the last call that uses it
function lifetimes({ blocks, calls, input, output }) {
  const life = blocks.map(() => null);
  calls.forEach((c, t) => {
    for (const b of c.uses) life[b] = [life[b]?.[0] ?? t, t];
  });
  // the client writes the input before the first call,
  // and reads the output after the last one
  life[input][0] = 0;
  life[output][1] = calls.length - 1;
  return life;
}
const meet = (p, q) => p[0] <= q[1] && q[0] <= p[1];
//#endregion
//#region needed
// the most that is alive at the same time. No plan can use less
function needed(sizes, life) {
  let most = 0, when = 0;
  const end = Math.max(...life.map(([, to]) => to));
  for (let t = 0; t <= end; t++) {
    let sum = 0;
    life.forEach(([from, to], b) => {
      if (from <= t && t <= to) sum += sizes[b];
    });
    if (sum > most) [most, when] = [sum, t];
  }
  return { bytes: most, when };
}
//#endregion
//#region place
// give every block a position, in the given order: the smallest gap
// between blocks that live at the same time, or else above them all
function place(sizes, life, order) {
  const at = [], done = [];
  for (const b of order) {
    const others = done.filter((o) => meet(life[o], life[b]))
      .sort((o, p) => at[o] - at[p]);
    let free = 0, best = null;           // free: above all others so far
    for (const o of others) {
      const gap = at[o] - free;
      if (gap >= sizes[b] && !(best?.gap <= gap)) best = { gap, free };
      free = Math.max(free, at[o] + sizes[o]);
    }
    at[b] = best ? best.free : free;
    done.push(b);
  }
  return at;
}
const largestFirst = (sizes, life) => place(sizes, life,
  sizes.map((_, b) => b).sort((b, c) => sizes[c] - sizes[b]));
//#endregion
const asTheyCome = (sizes, life) => place(sizes, life, sizes.map((_, b) => b).sort((b, c) => life[b][0] - life[c][0] || b - c));
const apart = (sizes) => { let n = 0; return sizes.map((s) => (n += s) - s); };
// where the last block ends
const total = (sizes, at) => sizes.reduce((m, s, b) => Math.max(m, at[b] + s), 0);
// the best plan there is, for a few blocks: every order of placing them
function bestOf(sizes, life) { let best = null; const n = sizes.length, go = (left, order) => { if (!left.length) { const at = place(sizes, life, order), t = total(sizes, at); if (!best || t < best.total) best = { at, order: [...order], total: t }; return; } left.forEach((b, i) => { order.push(b); go([...left.slice(0, i), ...left.slice(i + 1)], order); order.pop(); }); }; go([...Array(n).keys()], []); return best; }
//#region atRunTime
// an allocator that is called while the engine runs. It knows which
// pieces are free now, and nothing about what will be asked for later
function atRunTime(sizes, life, fits = 'first') {
  const at = [], live = new Set();
  const end = Math.max(...life.map(([, to]) => to));
  for (let t = 0; t <= end; t++) {
    life.forEach(([from], b) => {
      if (from !== t) return;
      const others = [...live].sort((o, p) => at[o] - at[p]);
      let free = 0, best = null;
      for (const o of others) {
        const gap = at[o] - free;
        if (gap >= sizes[b] && !(best && (fits === 'first'
          || best.gap <= gap))) best = { gap, free };
        free = at[o] + sizes[o];
      }
      at[b] = best ? best.free : free;
      live.add(b);
    });
    for (const b of live) if (life[b][1] === t) live.delete(b);
  }
  return at;
}
//#endregion
//#region overlaps
// pairs of blocks that live at the same time and share bytes
function overlaps(sizes, life, at) {
  const bad = [];
  for (let b = 0; b < at.length; b++)
    for (let c = 0; c < b; c++)
      if (meet(life[b], life[c])
        && at[b] < at[c] + sizes[c] && at[c] < at[b] + sizes[b])
        bad.push([c, b]);
  return bad;
}
//#endregion
//#region inPlace
// may the result of a call overwrite e? Yes, if e is not used later,
// has the same size, and result number i needs only number i of e
function mayOverwrite({ blocks, calls }, life, t, e) {
  const c = calls[t], y = c.writes;
  return blocks[e].kind !== 'weight' && life[e][1] === t
    && blocks[e].bytes === blocks[y].bytes
    && blocks[e].type === blocks[y].type
    && c.once && elementwise(c, e);
}
//#endregion
// once: the kernel writes each result once, after everything it needs for it was read (it does not add up in memory)
const N = require('book:lib/notation'), L = require('book:lib/lin');
function elementwise(c, e) { if (!c.d || !c.order) return false; const name = c.order.find((n, i) => c.args[i]?.block === e), all = [...(c.d.sum ? N.reads(c.d.sum.x) : []), ...N.reads(c.d.value)].filter((r) => r.buf === name); return all.length > 0 && all.every((r) => r.index.length === c.d.vars.length && r.index.every((x, i) => L.text(x) === c.d.vars[i] || (L.isConst(x) && x.k === 0 && c.extents?.[c.d.vars[i]] === 1))) && !(c.d.sum && N.reads(c.d.sum.x).some((r) => r.buf === name)); }
// join the blocks that may share: groups of blocks, each group with one life from the first to the last use
function groups(program, { share = true } = {}) {
  const life = lifetimes(program), into = program.blocks.map((_, b) => b), pairs = [], root = (b) => (into[b] === b ? b : root(into[b])); if (share) program.calls.forEach((c, t) => { if (c.writes === null || c.writes === undefined) return; for (const e of c.uses) if (e !== c.writes && mayOverwrite(program, life, t, e)) { into[c.writes] = root(e); pairs.push({ t, from: e, to: c.writes }); break; } });
  return { life, into: into.map((_, b) => root(b)), pairs };
}
//#region improve
// start with the largest first. Then take one block out of the order,
// put it back somewhere else, and keep the new order if it is no worse
function improve(sizes, life, { tries = 2000, random } = {}) {
  let order = sizes.map((_, b) => b).sort((b, c) => sizes[c] - sizes[b]);
  let at = place(sizes, life, order);
  const goal = needed(sizes, life).bytes;
  for (let i = 0; i < tries && total(sizes, at) > goal; i++) {
    const next = [...order];
    const [b] = next.splice(Math.floor(random() * next.length), 1);
    next.splice(Math.floor(random() * (next.length + 1)), 0, b);
    const moved = place(sizes, life, next);
    if (total(sizes, moved) <= total(sizes, at))
      [order, at] = [next, moved];
  }
  return at;
}
//#endregion
const improved = (sizes, life) => improve(sizes, life, { random: require('book:lib/testing').rng(1) });
/** weights first, one after the other; then the arena. → { at, arena, weights, needed, life, pairs } in bytes; at counts from start */
function planOf(program, { method = improved, share = true, start = 64 } = {}) {
  const { blocks } = program, { life, into, pairs } = groups(program, { share }), at = []; let n = start; blocks.forEach((b, i) => { if (b.kind === 'weight') { at[i] = n; n += b.bytes; } }); const weights = n - start, base = n;
  const ids = blocks.map((_, i) => i).filter((i) => blocks[i].kind !== 'weight' && into[i] === i), sizes = ids.map((i) => blocks[i].bytes), lives = ids.map((i) => { const all = into.map((r, b) => (r === i ? life[b] : null)).filter(Boolean); return [Math.min(...all.map((l) => l[0])), Math.max(...all.map((l) => l[1]))]; }), pos = method(sizes, lives); ids.forEach((i, k) => { at[i] = base + pos[k]; }); into.forEach((r, b) => { if (blocks[b].kind !== 'weight') at[b] = at[r]; });
  return { at, start, base, arena: total(sizes, pos), weights, needed: needed(sizes, lives), life, pairs, ids, sizes, lives, pos, end: base + total(sizes, pos) };
}
//#region poison
// before every call, fill all bytes that belong to no living block with
// NaN. A block that is still needed and was forgotten is destroyed
function poison(program, plan) {
  const { life, at } = plan, { blocks } = program;
  return (t, when, memory) => {
    if (when === 'after') return;
    const bytes = new Uint8Array(memory.buffer);
    const saved = blocks.flatMap((b, i) => (b.kind !== 'weight'
      && life[i][0] <= t && t <= life[i][1]
      ? [[at[i], bytes.slice(at[i], at[i] + b.bytes)]] : []));
    bytes.fill(0xff, plan.base, plan.end);       // four 0xff are a NaN
    for (const [p, data] of saved) bytes.set(data, p);
  };
}
//#endregion
module.exports = { poison, lifetimes, meet, needed, place, largestFirst, improve, improved, asTheyCome, apart, bestOf, atRunTime, overlaps, mayOverwrite, elementwise, groups, planOf, total };
