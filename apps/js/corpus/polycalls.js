// polycalls.js — call sites with several targets (CTK-JS-017 D3) and hot calls inlined in tjs (D4): a site of one, two,
// four and five targets (five is past what a call dispatches to directly), targets that return int32s, doubles,
// booleans and objects, a target that throws, a bound function and a built-in at a site among functions of the
// program, and inlined callees whose guards a wrong profile makes fail inside the inlined copy (they go on in the
// copy's generic region). The training run is the program itself; each phase runs often enough to be hot.

function Circle(r) {
  this.r = r;
}
Circle.prototype.area = function () {
  return 3 * this.r * this.r;
};
Circle.prototype.big = function () {
  return this.r > 5;
};
function Square(s) {
  this.s = s;
}
Square.prototype.area = function () {
  return this.s * this.s;
};
Square.prototype.big = function () {
  return this.s > 4;
};
function Rect(w, h) {
  this.w = w;
  this.h = h;
}
Rect.prototype.area = function () {
  return this.w * this.h;
};
Rect.prototype.big = function () {
  return this.w * this.h > 20;
};
function Tri(b, h) {
  this.b = b;
  this.h = h;
}
Tri.prototype.area = function () {
  return (this.b * this.h) / 2;
};
Tri.prototype.big = function () {
  return this.b > 6;
};
function Dot() {}
Dot.prototype.area = function () {
  return 0;
};
Dot.prototype.big = function () {
  return false;
};

// one target, an int32 result, inlined into the loop
function sumOne(shapes, n) {
  let t = 0;
  for (let i = 0; i < n; i++) t = (t + shapes[i % shapes.length].area()) | 0;
  return t;
}
// several targets, each count at a site of its own: the results join (int32s and the doubles of Tri's halves)
function sumTwo(shapes, n) {
  let t = 0;
  for (let i = 0; i < n; i++) t += shapes[i % shapes.length].area();
  return t;
}
function sumFour(shapes, n) {
  let t = 0;
  for (let i = 0; i < n; i++) t += shapes[i % shapes.length].area();
  return t;
}
function sumFive(shapes, n) {
  let t = 0;
  for (let i = 0; i < n; i++) t += shapes[i % shapes.length].area();
  return t;
}
// booleans from several targets
function countBig(shapes, n) {
  let c = 0;
  for (let i = 0; i < n; i++) if (shapes[i % shapes.length].big()) c++;
  return c;
}
function countBigFive(shapes, n) {
  let c = 0;
  for (let i = 0; i < n; i++) if (shapes[i % shapes.length].big()) c++;
  return c;
}

// objects from several targets: each makes a fresh object
function mkA(i) {
  return { k: 'a', v: i };
}
function mkB(i) {
  return { k: 'b', v: i * 2 };
}
function mkC(i) {
  return [i, i + 1];
}
function collect(makers, n) {
  let s = '';
  let v = 0;
  for (let i = 0; i < n; i++) {
    const o = makers[i % makers.length](i);
    if (Array.isArray(o)) v += o[1];
    else {
      s = o.k;
      v += o.v;
    }
  }
  return s + v;
}

// a target that throws, behind a site of two targets; the caller has no handler, its caller catches
function ok(x) {
  return x + 1;
}
function bad(x) {
  if (x % 7 === 6) throw new Error('bad ' + x);
  return x - 1;
}
function applyAll(fs, n) {
  let t = 0;
  for (let i = 0; i < n; i++) t = (t + fs[i % fs.length](i)) | 0;
  return t;
}
function guarded(fs, n) {
  try {
    return applyAll(fs, n);
  } catch (e) {
    return e.message;
  }
}

// a bound function and a built-in among functions of the program at one site
function twice(x) {
  return 2 * x;
}
const bound = twice.bind(null);
function mixed(fs, n) {
  let t = 0;
  for (let i = 0; i < n; i++) t += fs[i % fs.length](i - 3);
  return t;
}

// a small hot callee with a narrowed parameter and fields, inlined into its caller; the last calls pass a double and an
// object of another shape, so that its guards fail inside the inlined copy and go on in its generic region
function scale(p, k) {
  return p.x * k + p.y;
}
function scaleAll(ps, n, k) {
  let t = 0;
  for (let i = 0; i < n; i++) t += scale(ps[i % ps.length], k);
  return t;
}
// an inlined callee that calls another one (inlined into it), whose result is a boolean
function within(p, lo, hi) {
  return between(p.x, lo, hi) && between(p.y, lo, hi);
}
function between(x, lo, hi) {
  return x >= lo && x <= hi;
}
function countWithin(ps, n) {
  let c = 0;
  for (let i = 0; i < n; i++) if (within(ps[i % ps.length], 2, 8)) c++;
  return c;
}
// recursion is not inlined
function depth(n) {
  return n <= 0 ? 0 : 1 + depth(n - 1);
}

const one = [new Square(3), new Square(4), new Square(5)];
const two = [new Square(3), new Tri(3, 5), new Square(2), new Tri(4, 4)];
const four = [new Circle(2), new Square(3), new Rect(2, 5), new Tri(3, 3)];
const five = [new Circle(2), new Square(3), new Rect(2, 5), new Tri(3, 3), new Dot()];
console.log(sumOne(one, 200), sumTwo(two, 200), sumFour(four, 200), sumFive(five, 200));
console.log(countBig(four, 200), countBigFive(five, 200));
console.log(collect([mkA, mkB], 100), collect([mkA, mkB, mkC], 100));
console.log(guarded([ok, bad], 50), guarded([ok, bad], 5));
console.log(mixed([twice, bound], 60), mixed([twice, Math.abs], 60));
const pts = [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 9 }];
console.log(scaleAll(pts, 300, 2), scaleAll(pts, 3, 2.5), scaleAll([{ y: 1, x: 2 }, { x: 0.5, y: 1 }], 4, 3));
console.log(countWithin(pts, 300), countWithin([{ x: 2.5, y: 7 }, { x: 'a', y: 3 }], 4));
console.log(depth(40));
