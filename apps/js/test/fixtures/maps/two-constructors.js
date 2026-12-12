const N = 3000;
// one map path made by two constructors (the same prototype, different in-object slots): the profile names the objects
// `new A`'s; B's objects satisfy the claim of A's path too, but its cell already holds A's map (Q8: a bailout)
function A(a) { this.a = a; this.b = 1; }
function B(a) { this.a = a; this.b = 2; this.c = 3; this.d = 4; this.e = 5; this.f = 6; }
B.prototype = A.prototype;
A.prototype.sum = function () { return this.a + this.b; };
function work(os, n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const o = os[i & 1];
    o.a = (o.a + 1) & 255;
    s = (s + o.sum() + o.b) | 0;
  }
  return s;
}
let r = work([new A(1), new A(2)], N);
r = (r + work([new A(1), new B(2)], N)) | 0;
console.log(r);
