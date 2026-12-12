const N = 3000;
// a prototype method reassigned between two calls of a hot loop's function, and in the middle of the loop: code that
// took the method as a constant must call the new one
function A(x) { this.x = x; }
A.prototype.get = function () { return this.x; };
function work(a, n, swapAt) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    s = (s + a.get()) | 0;
    if (i === swapAt) A.prototype.get = function () { return this.x * 3; };
  }
  return s;
}
const a = new A(3);
let r = work(a, N, -1);
A.prototype.get = function () { return this.x * 2; };
r = (r + work(a, N, -1)) | 0;
r = (r + work(a, N, N >> 1)) | 0;
console.log(r);
