// regexps.js — RegExp objects on CTK-JS-006's engine (CTK-JS-004 design-doc/01 §13.15): literals and the constructor
// compile their pattern when the object is made (a bad pattern or bad flags throw SyntaxError with V8's message);
// source, flags and toString; exec's captures, index and input; lastIndex with g and y; test, and an own exec that
// test calls.
function check(pattern, flags) {
  try {
    return String(new RegExp(pattern, flags));
  } catch (e) {
    return e.name + ': ' + e.message;
  }
}
function all(re, s) {
  const out = [];
  let m;
  while ((m = re.exec(s)) !== null) out.push(m[0] + '@' + m.index + '/' + re.lastIndex);
  return out.join(' ');
}
const date = /(\d+)-(\d+)(?:-(\d+))?/;
console.log(date.exec('on 2026-12 or so'), date.exec('nothing'), date.lastIndex);
console.log(/a|ab/.exec('xabc'), /(a)|(b)/.exec('b'));
console.log(all(/o+/g, 'foo boo zoo'), all(/a/y, 'aab'));
const sticky = /b/y;
console.log(sticky.test('ab'), sticky.lastIndex, sticky.test('bb'), sticky.lastIndex, sticky.test('bb'), sticky.lastIndex, sticky.test('bb'), sticky.lastIndex);
const g = /x/g;
g.lastIndex = 5;
console.log(g.exec('xxx'), g.lastIndex, g.test('xxx'), g.lastIndex);
console.log(/ab+c/i.test('xABBCx'), /ab+c/i.test('ac'), /^$/.test(''), /undefined/.test(), /\bfoo\b/m.test('a\nfoo'));
console.log(check('a(b', ''), check('a', 'gg'), check('a', 'q'), check('[z-a]', ''), check('x{2,1}', ''));
console.log(check('a/b', 'gim'), check('', ''), check(/x+/g, 'i'), check(/y/m), new RegExp(/z/g).flags);
const custom = /q/;
custom.exec = s => (s === 'yes' ? [s] : null);
console.log(custom.test('yes'), custom.test('no'));
try {
  RegExp.prototype.exec.call({}, 'a');
} catch (e) {
  console.log(e.message);
}
const r = /(\w)(\w)?/g;
const m = r.exec('a b');
console.log(m.length, m[0], m[1], m[2], m.index, m.input, m.groups, Object.keys(m), r.lastIndex);
