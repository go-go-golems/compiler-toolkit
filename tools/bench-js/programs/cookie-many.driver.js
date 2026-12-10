// cookie-many: K generated Cookie headers parsed and K Set-Cookie values serialized, N times; the checksum is the number
// of pairs parsed, the serialized lengths summed, and one of each.
const cookie = require('cookie');
let seed = SEED;
const rnd = k => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k);
const NAMES = ['sid', 'theme', 'lang', 'cart', '_ga', 'csrf', 'pref', 'x-y'], VALS = ['abc', 'dark', 'en-US', 'E%3Dmc%5E2', '"quoted"', '1.2.3', 'a b', '%E2%9C%93'];
const headers = [];
for (let i = 0; i < K; i++) headers.push(Array.from({ length: 1 + rnd(6) }, () => NAMES[rnd(8)] + '=' + VALS[rnd(8)]).join('; '));
let pairs = 0, len = 0, last = '', one = '';
for (let n = 0; n < N; n++) {
  pairs = 0; len = 0;
  for (const h of headers) { const o = cookie.parse(h); for (const k in o) pairs++; one = JSON.stringify(o); }
  for (let i = 0; i < K; i++) { last = cookie.serialize(NAMES[i % 8], VALS[i % 8], { maxAge: i, path: '/', httpOnly: i % 2 === 0, sameSite: i % 3 ? 'lax' : 'strict' }); len += last.length; }
}
console.log(pairs, len, last, one);
