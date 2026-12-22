// lib/addresses.js: compute addresses by adding. An address like 13*k + j costs a multiplication in every step of the loop
// over k. A pointer that grows by 13 costs an addition, and what does not change in a loop is computed before it.
//   pointers(nest) gives the same tree with { ptrs: [{ name, from, start, by }] } at the loops and { ptr, off } at the accesses.
const L = require('book:lib/lin'), N = require('book:lib/notation'), { lin, vars, name } = L;
const accesses = (body, out = []) => { const inValue = (e) => { if (e.op === 'load') out.push(e); if (e.op === 'gather') e.ats.forEach((at) => out.push({ buf: e.buf, at })); for (const k of N.kids(e)) inValue(k); }; for (const s of body) if (s.s === 'for' || s.s === 'if') accesses(s.body, out); else { if (s.s === 'store') out.push(s); inValue(s.value); } return out; };
const linear = (at) => Object.keys(at.t).every((k) => !L.ATOMS.has(k)), part = (at, bound) => lin(0, Object.fromEntries(Object.entries(at.t).filter(([v]) => bound.has(v))));
function pointers(kernel) {
  let count = 0; const shift = new Map(); for (const a of accesses(kernel.body)) if (linear(a.at)) { const k = `${a.buf} ${L.text(lin(0, a.at.t))}`; shift.set(k, Math.min(shift.get(k) ?? 0, a.at.k)); } const shiftOf = (a) => shift.get(`${a.buf} ${L.text(lin(0, a.at.t))}`);
  const keyOf = (a, bound) => `${a.buf} ${shiftOf(a)} ${L.text(part(a.at, bound))}`;
  function walk(body, bound, have) {
    const place = (a) => { if (!linear(a.at)) return a; const p = have.get(keyOf(a, bound)); return p ? { ...a, ptr: p, off: a.at.k - shiftOf(a) } : a; };
    const value = (e) => N.map(e, (x) => (x.op === 'load' ? place(x) : x.op === 'gather' ? { ...x, places: x.ats.map((at) => place({ buf: x.buf, at })) } : null));
    return body.map((s) => {
      if (s.s === 'if') return { ...s, body: walk(s.body, bound, have) }; if (s.s !== 'for') return { ...(s.s === 'store' ? place(s) : s), value: value(s.value) };
      const inside = new Set([...bound, s.v]), ptrs = [], now = new Map();
      for (const a of accesses(s.body)) { if (!linear(a.at)) continue; const key = keyOf(a, inside), c = a.at.t[s.v] || 0, outer = have.get(keyOf(a, bound)) ?? null; if (now.has(key)) continue; if (!c && outer) { now.set(key, outer); continue; } if (!c && !Object.keys(part(a.at, bound).t).length && !shiftOf(a)) continue; const p = `p${count++}`; ptrs.push({ name: p, buf: a.buf, from: outer, base: outer ? null : L.plus(part(a.at, bound), L.num(shiftOf(a))), start: c, by: c * s.step }); now.set(key, p); }
      return { ...s, ptrs, body: walk(s.body, inside, now) };
    });
  }
  return { ...kernel, body: walk(kernel.body, new Set(), new Map()), pointers: true };
}
module.exports = { pointers, accesses };
