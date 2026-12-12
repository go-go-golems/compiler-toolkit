const N = 3000;
// a method's holder goes to dictionary mode (a property deleted, then more than 128 added) between calls of a hot loop's
// function and in the middle of the loop: the prototype constant's claim refuses a dictionary-mode holder
function K(v) { this.v = v; }
K.prototype.get = function () { return this.v; };
K.prototype.tmp = 1;
function work(k, n, at) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    s = (s + k.get() + k.v) | 0;
    if (i === at) delete K.prototype.tmp;
  }
  return s;
}
const k = new K(3);
let r = work(k, N, -1);
r = (r + work(k, N, N >> 1)) | 0;
for (let j = 0; j < 200; j++) K.prototype['p' + j] = j;
K.prototype.get = function () { return this.v + 1; };
r = (r + work(k, N, -1)) | 0;
console.log(r);
