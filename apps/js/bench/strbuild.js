// strbuild: a 200-character string built by += one character at a time (cons strings), then scanned with charCodeAt
// into a hash (which flattens it); one string per unit.
function build(len, seed) {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(97 + ((i * 7 + seed) % 26));
  return s;
}
function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
function run(n) {
  let t = 0;
  for (let r = 0; r < n; r++) t = (t + hash(build(200, r))) | 0;
  return t;
}
console.log(run(N));
