// strfast.js — CTK-JS-015's string and number paths against node (design-doc/01 §5, §6, §7.2): the known built-ins
// called directly (and the same calls on other callees), the search methods on one- and two-byte strings, cons strings
// and `+`, and number to string at its edges.

// the known built-ins, and calls of the same names that are not them
function knownPart() {
  function f(s, x, n) {
    const r = [];
    r.push(Math.sqrt(x), Math.sqrt(n), String.fromCharCode(65 + n), String(x), String(n), Number('12.5'), Number(s));
    r.push(parseInt('ff', 16), parseInt('42px'), s.indexOf('lo'), s.indexOf('l', 3), s.lastIndexOf('l'), s.includes('ell'));
    r.push(s.startsWith('he'), s.startsWith('l', 2), s.slice(1, 3), s.slice(-2), s.charAt(1), s.charAt(9));
    return r.join('|');
  }
  console.log(f('hello', 2.25, 3));
  console.log(f('héllo', 7, 10));
  const g = (o) => o.indexOf(2);
  console.log(g([1, 2, 3]), g('a2'));
  const M = { sqrt: (x) => 'mine ' + x };
  console.log(M.sqrt(4), String(Symbol('q')), Number(), String());
  let shadow = 0;
  function h(t) { return t.slice(1) + t.charAt(0); }
  console.log(h('abc'));
  try { h([1, 2, 3]); } catch (e) { console.log(e.constructor.name); }
  try { String.prototype.indexOf.call(null, 'x'); } catch (e) { console.log(e.constructor.name); }
  function k(o) { return o.startsWith('x'); }
  try { k({ startsWith: 5 }); } catch (e) { console.log(e.constructor.name); }
  console.log(String({ toString() { return 'obj'; } }), Number({ valueOf() { return 7; } }));
  let acc = 0;
  for (let i = 0; i < 1000; i++) acc += Math.sqrt(i * 1.5);
  console.log(acc);
}
knownPart();

// the search methods on one- and two-byte subjects and patterns, empty patterns, `from` past either end
function searchPart() {
  let seed = 12345;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const alphabets = ['ab', 'abc ', 'aéb', 'aāb', 'Āāa'];
  const make = (alpha, len) => {
    let s = '';
    for (let i = 0; i < len; i++) s += alpha.charAt(rand(alpha.length));
    return s;
  };
  let h = 0;
  const mix = (x) => {
    h = (h * 31 + (x | 0)) | 0;
  };
  for (let round = 0; round < 400; round++) {
    const s = make(alphabets[rand(alphabets.length)], rand(40));
    const t = rand(4) === 0 ? make(alphabets[rand(alphabets.length)], rand(4)) : s.slice(rand(s.length + 1), rand(s.length + 1)).slice(0, 5);
    const from = rand(s.length + 6) - 3;
    mix(s.indexOf(t));
    mix(s.indexOf(t, from));
    mix(s.lastIndexOf(t));
    mix(s.lastIndexOf(t, from));
    mix(s.includes(t, from) ? 1 : 2);
    mix(s.startsWith(t, from) ? 3 : 4);
    mix(s.endsWith(t, from) ? 5 : 6);
    if (round < 6) console.log(JSON.stringify([s, t, from, s.indexOf(t, from), s.lastIndexOf(t, from), s.startsWith(t, from), s.endsWith(t, from)]));
  }
  console.log('search hash', h);
  console.log('abc'.indexOf(''), 'abc'.indexOf('', 5), 'abc'.lastIndexOf(''), 'abc'.lastIndexOf('', -2), ''.indexOf(''), ''.lastIndexOf('x'));
  console.log('abā'.indexOf('ā'), 'abc'.indexOf('ā'), 'abc'.includes('āb'), 'aāb'.indexOf('b'), 'aāb'.lastIndexOf('a'));
  console.log('aaa'.indexOf('aa', 1), 'aaa'.lastIndexOf('aa'), 'xyz'.startsWith('yz', 1), 'xyz'.endsWith('xy', 2), 'xyz'.startsWith('', 3), 'xyz'.endsWith('', 0));
}
searchPart();

// cons strings: += chains, a two-byte character in the middle, flattening by a read; GenericAdd's string cases
function consPart() {
  function chain(n, mid) {
    let s = '';
    for (let i = 0; i < n; i++) s += i === mid ? 'ā' : String.fromCharCode(97 + (i % 26));
    return s;
  }
  function pre(n) {
    let s = '';
    for (let i = 0; i < n; i++) s = String.fromCharCode(65 + (i % 26)) + s;
    return s;
  }
  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }
  const add = (a, b) => a + b;
  for (const n of [0, 1, 12, 13, 14, 40, 300]) {
    const a = chain(n, -1);
    const b = chain(n, n >> 1);
    const c = pre(n);
    console.log(n, a.length, hash(a), b.length, hash(b), c.length, hash(c), a.slice(0, 5), b.slice(n >> 1, (n >> 1) + 2), c.slice(-3));
    const d = a + b + c;
    console.log(d.length, hash(d), d.indexOf('ā'), JSON.stringify(d.slice(10, 16)));
  }
  console.log(add('ab', 'cd'), add('abcdefghijklm', 'nopqrstuvwxyz'), add('x', 1), add(1, 'x'), add('y', 2.5), add(2.5, 'y'));
  console.log(add('a', -0), add('a', NaN), add(1e21, 'z'), add('a', true), add('a', null), add([1, 2], 'b'), add({ toString() { return 'T'; } }, 'u'));
  console.log(add(1, 2), add(1.5, 2), add('āĂăĄąĆć', 'abcdefgh'), add('', 'abcdefghijklmnop').length);
  let t = '';
  for (let i = 0; i < 2000; i++) t += i;
  console.log(t.length, hash(t), t.slice(1000, 1010));
}
consPart();

// number to string: the edges, integers of each digit count, and a seeded sweep
function numberPart() {
  const edges = [0, -0, 1, -1, 2 ** 31, -(2 ** 31), 2 ** 31 - 1, 2 ** 32, 2 ** 32 - 1, 1e21, 1e-7, 1e-6, 5e-324, Number.MAX_VALUE,
    0.1 + 0.2, 123456789012345680000, 1.5e300, -2.5e-300, 9007199254740993, 4.35, 0.000001, 100, 1e20, 123e-20];
  console.log(edges.map(String).join(' '));
  let p = 1;
  const ints = [];
  for (let d = 1; d <= 10; d++) {
    ints.push(p, p - 1, -p, 7 * p + 3);
    p *= 10;
  }
  console.log(ints.map((x) => '' + x).join(' '));
  let seed = 99;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed;
  };
  let h = 0;
  for (let i = 0; i < 3000; i++) {
    const a = rand() - (1 << 30);
    const b = rand() / (rand() + 1);
    const c = (rand() % 2000) / 8;
    const s = String(a) + '|' + b + '|' + c + '|' + (a | 0) * 37;
    for (let j = 0; j < s.length; j++) h = (h * 31 + s.charCodeAt(j)) | 0;
    if (i < 4) console.log(s);
  }
  console.log('numstr hash', h);
}
numberPart();
