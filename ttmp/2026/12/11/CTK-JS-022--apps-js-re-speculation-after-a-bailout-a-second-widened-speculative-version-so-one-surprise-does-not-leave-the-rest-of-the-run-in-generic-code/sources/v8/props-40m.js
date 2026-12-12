const N = 40000000;
// props: named properties of plain objects in a loop: points made by a literal and by a constructor, their fields read
// and written (monomorphic sites), and a site that sees both shapes (polymorphic); per unit one point of each kind.
function Point(x, y) {
  this.x = x;
  this.y = y;
}
function make(i) {
  return { x: i & 255, y: (i >> 8) & 255, z: i & 7 };
}
function step(p, q) {
  p.x = (p.x + q.x) & 1023;
  p.y = (p.y + q.y) & 1023;
  return p.x + p.y;
}
function sumX(o) {
  return o.x + o.y;
}
function run(n) {
  const acc = new Point(1, 2);
  let t = 0;
  for (let i = 0; i < n; i++) {
    const a = make(i);
    const b = new Point(i & 15, i & 31);
    t = (t + step(acc, a) + step(acc, b) + sumX(a) + sumX(b) + a.z) | 0;
  }
  return t;
}
console.log(run(N));
