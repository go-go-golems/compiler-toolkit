const N = 3000;
// a getter installed on a prototype between the receiver and the method's holder, and a setter on a prototype that a
// store then runs: map checks of the receiver alone see neither (between calls, and in the middle of the loop)
function B() { this.v = 1; }
B.prototype.f = function () { return 1; };
function C() { B.call(this); }
C.prototype = Object.create(B.prototype);
let calls = 0;
function install() {
  Object.defineProperty(C.prototype, 'f', { get() { calls++; return () => 2; }, configurable: true });
  Object.defineProperty(B.prototype, 'w', { set(x) { calls += x & 1; }, configurable: true });
}
function work(c, n, at) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    s = (s + c.f()) | 0;
    c.w = i;
    if (i === at) install();
  }
  return s;
}
let r = work(new C(), N, -1);
install();
r = (r + work(new C(), N, -1)) | 0;
delete C.prototype.f;
delete B.prototype.w;
r = (r + work(new C(), N, N >> 1)) | 0;
console.log(r + calls);
