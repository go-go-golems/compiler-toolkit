// strmethods.js — String.prototype's methods (CTK-JS-003) on one-byte and two-byte strings, strings built by += past the
// cons threshold (13 code units), and comparisons. No arrays: split and the methods that return arrays are later.
const ascii = 'Hello, World';
const wide = 'Grünes, 世界! Ωμεγα Жук';
const emoji = 'a😀b';
function each(s) {
  console.log(s.length, s.charAt(1), s.charCodeAt(1), s.codePointAt(1), s.at(-1), s.at(100), s.charAt(100), s.charCodeAt(-1));
  console.log(s.indexOf('o'), s.indexOf('o', 5), s.lastIndexOf('o'), s.lastIndexOf('o', 5), s.indexOf(''), s.lastIndexOf(''), s.indexOf('zz'));
  console.log(s.includes('l'), s.startsWith('He'), s.startsWith('l', 2), s.endsWith('d'), s.endsWith('l', 4));
  console.log(s.slice(1, 4), s.slice(-3), s.slice(4, 1), s.substring(4, 1), s.substring(-2, 3), s.substr(-4, 2), s.substr(2));
  console.log(s.toUpperCase(), s.toLowerCase());
  console.log('[' + s.padStart(20, '*-') + ']', '[' + s.padEnd(16) + ']', s.repeat(2), s.concat('|', 1, '|', true));
}
each(ascii);
each(wide);
each(emoji);
console.log('[' + '  \t trim me \n '.trim() + ']', '[' + '  x  '.trimStart() + ']', '[' + '  x  '.trimEnd() + ']', '[' + '　 x﻿'.trim() + ']');
let built = '';
for (let i = 0; i < 40; i++) built += String.fromCharCode(97 + (i % 26));
console.log(built, built.length, built.indexOf('xyz'), built.slice(24, 30), built.toUpperCase().slice(-5));
let mixed = 'ab';
for (let i = 0; i < 10; i++) mixed = mixed + (i % 3 === 0 ? 'é' : i % 3 === 1 ? '中' : 'z') + mixed.length;
console.log(mixed, mixed.length, mixed.charCodeAt(4), mixed.lastIndexOf('中'));
console.log(String.fromCharCode(72, 105, 0x4e2d, 65536 + 65), String.fromCodePoint(128512, 65, 0x4e2d), 'x'.codePointAt(0));
console.log('abc' < 'abd', 'abc' === 'ab' + 'c', 'é' > 'z', '中' > 'é', 'Z' < 'a', built === built.slice(0), built + '' === built);
console.log(typeof ascii, typeof ascii.length, ascii[0], ascii[ascii.length - 1], ascii['length'], wide[7], 'abc'[5]);
console.log('x'.toString(), 'y'.valueOf(), String(123), String(null), String(undefined), String(true));
function key(k) {
  const o = {};
  o[k] = k.length;
  o['k' + k] = 1;
  return o[k] + o['k' + k] + (o.missing === undefined ? 10 : 0);
}
console.log(key('alpha'), key('中文'), key('0'), key('42'));
try {
  'x'.repeat(-1);
} catch (e) {
  console.log(String(e));
}
try {
  String.fromCodePoint(-1);
} catch (e) {
  console.log(String(e));
}
try {
  null.toString();
} catch (e) {
  console.log(String(e));
}
