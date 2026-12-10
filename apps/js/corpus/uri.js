'use strict';
// uri.js — encodeURIComponent, encodeURI, decodeURIComponent, decodeURI (CTK-JS-011 design-doc/01 §4.5): UTF-8 escapes,
// the reserved sets, surrogate pairs, and URIError for every malformed input
const texts = ['abc', 'a b&c=d/e?f#g', 'é ü ñ', '日本語', '😀 smile', "-_.!~*'()", ';/?:@&=+$,#'];
for (const t of texts) {
  const c = encodeURIComponent(t);
  const u = encodeURI(t);
  console.log(c, u, decodeURIComponent(c) === t, decodeURI(u) === t, decodeURI(c));
}
const bad = ['%', '%zz', '%e6%97', '%c0%80', '%ed%a0%80', '%f4%90%80%80', '%80', 'a%2', '%e6%97%a5%'];
for (const b of bad) {
  try { console.log(decodeURIComponent(b)); } catch (e) { console.log(e.name, e.message, e instanceof URIError, e instanceof Error); }
}
try { encodeURIComponent('\ud800'); } catch (e) { console.log(e.name, e.message); }
try { encodeURI('a\udc00'); } catch (e) { console.log(e.name, e.message); }
console.log(decodeURIComponent('%41%2f%E6%97%A5'), decodeURI('%41%2f%E6%97%A5%23'), new URIError('m').name, String(new URIError('x')));
