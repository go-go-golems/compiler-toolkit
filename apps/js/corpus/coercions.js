// coercions.js: the cases of PR #46's review, compared with node. ++ and -- convert to a number before adding
// (never concatenate), string keys at array indices past 2^31 are no characters, and repeat's count is
// ToIntegerOrInfinity before its range check.
function inc(x) { return ++x; }
function postInc(x) { x++; return x; }
function dec(x) { return --x; }
const obj = { valueOf() { return 5; }, toString() { return 'q'; } };
console.log(inc('1'), typeof inc('1'), postInc('a'), inc(obj), inc(true), inc(undefined), dec(null), dec('3'), inc(1.5), inc(2147483647));

function charAt(s, k) { return s[k]; }
function own(s, k) { return Object.prototype.hasOwnProperty.call(s, k); }
function index(k) { console.log(k, charAt('abc', k), own('abc', k)); }
index('2'); index('3'); index('2147483647'); index('2147483648'); index('4294967294'); index('4294967295'); index('99999999999');

function rep(s, c) { return '[' + s.repeat(c) + ']'; }
console.log(rep('x'), rep('x', NaN), rep('x', -0.5), rep('x', -0.99), rep('x', 2.9), rep('x', '2'), rep('x', null), rep('', 5));
function bad(c) { try { rep('x', c); } catch (e) { console.log(String(e)); } }
bad(-1); bad(-1.5); bad(Infinity); bad(-Infinity);
