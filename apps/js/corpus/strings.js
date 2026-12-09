// strings.js — strings with characters V8 escapes in a listing (a tab, a newline, a carriage return, a backslash, a NUL,
// a Latin-1 letter: all one-byte strings, which the importer decodes exactly), and strings built from them.
function columns(a, b) {
  return a + '\t' + b;
}
function windowsPath(parts) {
  let p = 'C:';
  for (let i = 0; i < parts.length; i++) p += '\\' + parts[i];
  return p;
}
function codes(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) out += (i ? ',' : '') + s.charCodeAt(i);
  return out;
}
const parts = [];
parts.push('dir', 'file');
const crlf = 'one\r\ntwo';
const nul = 'x\0y';
const cafe = 'café crème';
console.log(columns('name', 'value'), windowsPath(parts), windowsPath(parts).split('\\').length);
console.log(codes(crlf), crlf.split('\n').length, codes(nul), cafe, cafe.length, codes(cafe));
console.log(JSON.stringify(columns('a\\b', 'c\nd')));
