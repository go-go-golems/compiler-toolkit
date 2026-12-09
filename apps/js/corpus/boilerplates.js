// Object and array literals whose boilerplates V8 prints only by their size, numbers it prints with six digits, and
// strings it prints only in part: all recovered from this text (src/source.ts).
function shapes(n, k, v) {
  const plain = { a: 1, b: 'two', c: n, d: [1, 2.5, 'x'], e: { x: 1, y: [n, 2] }, g: -0.5, h: !0, i: void 0, j: null, k: `t`, l: 1 / 3 };
  const computed = { x: 1, [k]: 2, y: 3 };
  const indexed = { 1: 'a', x: 2, 0x10: 3, 1.5: 4, 'q r': 5 };
  const twice = { x: 1, x: v };
  const indexedComputed = { 5: n, five: n, 6: k };
  const accessors = { get g() { return n * 2; }, h: 2, set s(w) { this.h = w; } };
  const bare = { m() { return 'm'; }, __proto__: null, n: 1 };
  const spread = { a: 1, ...v };
  const holes = [n, [1, 2], { p: n }, , 7.25, 'z'];
  const doubles = [1.5, 2, -0.25];
  const spreadArray = [1, ...v, 2];
  const deep = { list: [{ a: [1, { b: 2 }] }, [[3]]], empty: {}, none: [] };
  accessors.s = 9;
  return [plain, computed, indexed, indexedComputed, twice, accessors.g, accessors.h, bare.m(), bare.n, Object.getPrototypeOf(bare), spread, holes, holes.length, doubles, spreadArray, deep];
}
function numbers(x) {
  const third = 0.3333333333333333;
  return [third, closeTo(third), 365.25 * x, 1000 * 60 * 60 * 24 * 365.25, 1e21, 1.7976931348623157e308, 2 ** 0.5, 5e-324, -1.5 * x, 7 / 2];
}
// a number V8 prints as 0.333333 too: in a function of its own, or the two would be ambiguous (each function's
// numbers are recovered from its own text)
function closeTo(x) {
  return x === 0.33333333333333337;
}
function strings() {
  const accents = 'café ✓ 日本';
  const long = '01234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789';
  return [accents, accents.length, long.length, long.slice(1095, 1100), { name: 'über', '☃': 'snow' }];
}
function dead(flag) {
  0 && (module.exports = { dead: [1] });
  if (false) return [2, 3];
  const out = [];
  for (let i = 0; i < 2; i = i + [1][0]) out.push({ i, tag: ['loop', i] });
  switch (flag) {
    case 1: out.push([flag, 'one']); break;
    default: out.push([flag, 'other']);
  }
  return out;
  [4, 5];
}
console.log(JSON.stringify(shapes(7, 'z', [8, 9])));
console.log(JSON.stringify(numbers(2)));
console.log(JSON.stringify(strings()));
console.log(JSON.stringify(dead(1)), JSON.stringify(dead(2)));
