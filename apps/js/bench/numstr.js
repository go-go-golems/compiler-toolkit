// numstr: numbers to strings and back, an integer and a double per unit: String(i * 37) and '' + i / 8, their digits
// summed by charCodeAt, parsed again by parseInt and Number.
function digits(s) {
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) d += c - 48;
  }
  return d;
}
function run(n) {
  let t = 0;
  for (let i = 0; i < n; i++) {
    const a = String(i * 37);
    const b = '' + i / 8;
    t = (t + digits(a) + digits(b) + a.length + (parseInt(a, 10) % 97) + (Number(b) * 8 === i ? 1 : 0)) | 0;
  }
  return t;
}
console.log(run(N));
