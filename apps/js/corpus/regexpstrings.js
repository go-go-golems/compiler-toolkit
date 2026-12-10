'use strict';
// regexpstrings.js — the String methods with regular expressions (CTK-JS-011 design-doc/01 §4.6): match, matchAll,
// replace and replaceAll ($ patterns, a function), search, split (captures, limits, the empty pattern), through
// RegExp.prototype[@@match] … [@@split]; lastIndex, global and sticky; a user-defined exec and @@replace
const s = 'The quick brown fox jumps over the lazy dog';
console.log(s.match(/o/g), s.match(/(qu)(ick)/), s.match(/zzz/), 'aaa'.match(/a*?/g), s.search(/fox/), s.search('dog'), s.search(/cat/));
console.log(s.replace(/o/g, '0'), s.replace('the', 'THE'), s.replace(/(\w+) (\w+)/, '$2 $1'), 'abc'.replace(/b/, "[$`|$&|$'|$$|$0|$1]"));
console.log('a-b-c'.replace(/-/g, (m, p, str) => `<${m}${p}${str.length}>`), 'x1y22z'.replace(/(\d)(\d)?/g, (m, a, b) => `(${a},${b})`));
console.log('aaa'.replaceAll('a', 'b'), 'aaa'.replaceAll(/a/g, '$&$&'), 'abab'.replaceAll('', '-'), 'a.b.c'.replaceAll('.', (m, i) => i));
try { 'a'.replaceAll(/a/, 'b'); } catch (e) { console.log(e.message); }
console.log('a, b,c'.split(/\s*,\s*/), 'a1b2c3'.split(/\d/), 'a1b2c3'.split(/(\d)/), 'abc'.split(/(?:)/), ''.split(/x/), ''.split(/(?:)/), 'a,b,c'.split(/,/, 2));
console.log([...'a1b22c333'.matchAll(/\d+/g)].map(m => m[0] + '@' + m.index), [...'xyz'.matchAll('y')].length);
const re = /o/g;
re.lastIndex = 5;
console.log(re.exec(s).index, re.lastIndex, s.replace(re, '*').length, re.lastIndex);
const sticky = /\w+/y;
sticky.lastIndex = 4;
console.log(sticky.exec(s)[0], sticky.lastIndex, sticky.test(s), sticky.lastIndex);
const fake = { [Symbol.replace](str, r) { return `replaced ${str} with ${r}`; } };
console.log('abc'.replace(fake, 'x'), 'a+b'.split('+'), 'AbC'.replace(/b/i, x => x.toLowerCase()));
const custom = /b/;
custom.exec = function (str) { console.log('exec called'); return null; };
console.log('abc'.replace(custom, 'x'), custom.test('abc'), 'xAy'.replace(/a/gi, '$$'));
