const N = 3000;
// a getter on the global object replaces a global that a hot loop reads (between calls and in the middle of the loop):
// the global load never runs the getter in speculative code (a bailout)
globalThis.G = 5;
let reads = 0;
function install() { Object.defineProperty(globalThis, 'G', { get() { reads++; return 7; }, configurable: true }); }
function work(n, at) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    s = (s + G) | 0;
    if (i === at) install();
  }
  return s;
}
let r = work(N, -1);
r = (r + work(N, N >> 1)) | 0;
r = (r + work(N, -1)) | 0;
console.log(r, reads);
