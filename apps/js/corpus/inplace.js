// inplace.js — CTK-JS-021: profiled hot loops that update numbers in place allocate nothing. Double fields written
// through R1's split stores (CTK-JS-018: check_maps, then store_field), the first object's fields Smis at first
// (nbody's sun); double elements updated in place; a Smi stored into a double array at a site whose training run saw
// only Smis stored (navier-stokes' `p[i] = 0`), with double work after it in the same loop. test/inplace.test.ts runs it
// with a collection at every allocation and counts them.
function Body(x, vx) {
  this.x = x;
  this.vx = vx;
}
function advance(bs, dt) {
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    b.vx -= dt * b.x;
    b.x += dt * b.vx;
  }
}
function addFields(x, s, dt) {
  for (let i = 0; i < x.length; i++) x[i] += dt * s[i];
}
function project(p, d) {
  for (let i = 0; i < p.length; i++) {
    p[i] = 0;
    d[i] = d[i] * 0.5 + 0.25;
  }
}
function run(n) {
  const bs = [new Body(0, 0), new Body(1.5, 0.25), new Body(-2.25, 0.125)];
  const x = [];
  const s = [];
  const p = [];
  const d = [];
  for (let i = 0; i < 16; i++) {
    x.push(0);
    s.push(i * 0.5 + 0.125);
    p.push(0.5);
    d.push(i + 0.75);
  }
  for (let k = 0; k < n; k++) {
    advance(bs, 0.01);
    addFields(x, s, 0.01);
    project(p, d);
    p[k & 15] = k * 0.25;
  }
  let sum = 0;
  for (let i = 0; i < 16; i++) sum += x[i] + p[i] + d[i];
  for (const b of bs) sum += b.x + b.vx;
  return Math.round(sum * 1e6);
}
console.log(run(2000));
