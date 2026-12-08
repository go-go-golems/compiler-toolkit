// text.js — strings built in loops: a histogram drawn with characters, numbers padded and joined into lines, run-length
// encoding and decoding, a string reversed character by character, and words counted by scanning.
function bar(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += '#';
  return s;
}
function pad(n, width) {
  let s = '' + n;
  while (s.length < width) s = ' ' + s;
  return s;
}
function encode(s) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (j < s.length && s[j] === s[i]) j++;
    out += (j - i) + s[i];
    i = j;
  }
  return out;
}
function decode(s) {
  let out = '';
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) n = n * 10 + (c - 48);
    else {
      for (let k = 0; k < n; k++) out += s[i];
      n = 0;
    }
  }
  return out;
}
function reverse(s) {
  let out = '';
  for (let i = s.length - 1; i >= 0; i--) out += s.charAt(i);
  return out;
}
function words(s) {
  let n = 0;
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const space = s[i] === ' ';
    if (!space && !inWord) n++;
    inWord = !space;
  }
  return n;
}
const counts = [];
counts.push(3, 7, 1, 5);
let chart = '';
for (let i = 0; i < counts.length; i++) chart += pad(i, 2) + ' |' + bar(counts[i]) + '\n';
console.log(chart + pad(12345, 8) + '|');
const packed = encode('aaabccddddde');
console.log(packed, decode(packed), decode(packed) === 'aaabccddddde', reverse('stressed'), words('  the quick  brown fox '));
