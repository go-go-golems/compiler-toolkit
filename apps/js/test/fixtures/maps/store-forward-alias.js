const N = 3000;
// two names for one object in the loop: a store through one must be seen by a load through the other (load
// elimination's aliasing), and a call that may write anything must forget every field it could change
function Q(v) { this.v = v; }
function touch(q) { q.v = q.v + 100; }
function work(a, objs, n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const b = objs[i & 1];
    const before = a.v;
    b.v = b.v + 1;
    s = (s + before + a.v) | 0;
    if ((i & 1023) === 0) touch(a);
    s = (s + a.v) | 0;
  }
  return s;
}
const a = new Q(1);
console.log(work(a, [a, new Q(2)], N));
