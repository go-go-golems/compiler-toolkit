const N = 3000;
// a polymorphic site whose maps put the key at the same offset in two representations (a Double field and a Tagged
// one): no merge, a dispatch; a third kind of object later
function P(x) { this.x = x; }
function Q(x) { this.x = x; }
function R(x) { this.x = x; }
function work(os, n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const x = os[i % os.length].x;
    s = (s + (typeof x === 'number' ? x * 2 : x.length)) | 0;
  }
  return s;
}
let r = work([new P(1.5), new Q('ab')], N);
r = (r + work([new P(2.5), new Q('abc'), new R(7)], N)) | 0;
console.log(r);
