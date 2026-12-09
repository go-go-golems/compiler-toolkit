// strsearch: searching a 4000-character text built once: per unit a 4-character slice of it, then indexOf,
// includes, startsWith and lastIndexOf.
function text(len) {
  let s = '';
  for (let i = 0; i < len; i++) s += 'abcde fghij klmno'.charAt((i * i + 3 * i) % 17);
  return s;
}
function run(n) {
  const t = text(4000);
  let s = 0;
  for (let r = 0; r < n; r++) {
    const at = r % 3900;
    const w = t.slice(at, at + 4);
    s = (s + t.indexOf(w) + (t.includes(w + 'q') ? 1 : 0) + (t.startsWith(w, at) ? 2 : 0) + t.lastIndexOf(w.charAt(0))) | 0;
  }
  return s;
}
console.log(run(N));
