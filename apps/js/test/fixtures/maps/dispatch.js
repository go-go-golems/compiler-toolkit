const N = 3000;
// R3: a method call dispatched on the receiver's map, three kinds of task in training; then a fourth kind the dispatch
// never saw, and a method replaced on a prototype (the cell's constant is stale: the epoch changes), between and inside
// the hot loop's calls; every result stays right
function A(v) { this.v = v; }
A.prototype.run = function (x) { return (x + this.v) | 0; };
function B(v) { this.v = v; this.w = 1; }
B.prototype.run = function (x) { return (x ^ this.v) | 0; };
function C(v) { this.w = 2; this.v = v; }
C.prototype.run = function (x) { return (x * 3 + this.w) | 0; };
function D(v) { this.v = v; }
D.prototype.run = function (x) { return (x - this.v) | 0; };
function step(ts, x, at) {
  for (let i = 0; i < ts.length; i++) {
    x = ts[i].run(x) & 65535;
    if (i === at) B.prototype.run = function (y) { return (y + 7) | 0; };
  }
  return x;
}
const ts = [new A(1), new B(2), new C(3), new A(4), new B(5), new C(6)];
let x = 1;
for (let k = 0; k < N; k++) x = step(ts, x, -1);
ts.push(new D(9));
for (let k = 0; k < N; k++) x = step(ts, x, -1);
x = step(ts, x, 2);
for (let k = 0; k < N; k++) x = step(ts, x, -1);
console.log(x);
