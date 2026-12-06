// 66-qjs-depth.js LO HI STEP — JavaScript recursion of LO, LO+STEP, … levels; prints each depth reached and stops at the
// first caught error. A trap of the engine ends the process: the last "ok" line is then the deepest level reached.
function r(n) { return n ? 1 + r(n - 1) : 0; }
const [lo, hi, step] = scriptArgs.slice(1).map(Number);
for (let n = lo; n <= hi; n += step) {
  try { r(n); print("ok", n); } catch (e) { print("caught", n, e.name, e.message); break; }
}
