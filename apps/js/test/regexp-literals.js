// Run as one whole program. Print the half-open match span, capture values and observable state.
const rows = [
  [/^[0-9]+$/, '120', 2],
  [/^[0-9]+$/, '120\n', 0],
  [/^([0-9]+)$/g, '23', 1],
  [/(\d+)/g, 'a123b', 2],
  [/(\d+)/y, 'a123', 0],
  [/(\d+)/y, 'a123', 1],
  [/\s+/g, '🐈\t\u00a0\nx', 0],
  [/\s+/gy, 'x', 2],
  [/^\([^?]/, '(a', 0],
  [/^\([^?]/, '(?', 0],
  [/^[^@![\].,$*+?^{}()|\\/]+/, 'abc/def', 0],
  [/[-*+?.^$()|[\]]/, 'abcdef]', 0],
  [/[a-z]+$/, 'ab.cd', 0],
  [/[a-z]+$/y, 'ab.cd', 0],
  [/([a-z]+)/i, 'AB', 0],
  [/(a|ab)(b)?/g, 'ab', 0],
  [/([a-z])\1/, 'abb', 0],
  [/[0-9]+/, '', 0],
];
for (const [re, s, at] of rows) {
  re.lastIndex = at;
  const m = re.exec(s);
  if (m) console.log(m.index, m.index + m[0].length, m.length, m[0], m[1], m[2], re.lastIndex);
  else console.log('miss', re.lastIndex);
}
console.log('a b\t c'.split(/\s+/).join('|'), 'a123'.replace(/(\d+)/g, '<$1>'));
console.log(/^[0-9]+$/.test('01'), 'x23'.match(/\d+/)[0]);
