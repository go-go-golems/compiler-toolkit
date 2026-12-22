// lib/guard.js: a reader's program, changed so that a loop without end stops with a message instead of freezing the page.
// Every condition of a for or while loop first calls __tick(), which counts and throws when there were too many turns.
function skip(s, i) {                       // the position after the string, comment or template that begins at i, or i
  const c = s[i];
  if (c === '/' && s[i + 1] === '/') { const e = s.indexOf('\n', i); return e < 0 ? s.length : e; }
  if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); return e < 0 ? s.length : e + 2; }
  if (c === "'" || c === '"' || c === '`') { let k = i + 1; while (k < s.length && s[k] !== c) k += s[k] === '\\' ? 2 : 1; return k + 1; }
  return i;
}
function closing(s, i) {                    // s[i] is '(': the position of its ')', and the semicolons directly inside
  const semis = []; let depth = 0;
  for (let k = i; k < s.length; k++) {
    const n = skip(s, k); if (n > k) { k = n - 1; continue; }
    if ('([{'.includes(s[k])) depth++; else if (')]}'.includes(s[k])) { if (--depth === 0) return [k, semis]; } else if (s[k] === ';' && depth === 1) semis.push(k);
  }
  return [-1, semis];
}
function guard(s) {
  let out = '';
  for (let i = 0; i < s.length;) {
    const n = skip(s, i); if (n > i) { out += s.slice(i, n); i = n; continue; }
    const m = /[\w$.]/.test(s[i - 1] || '') ? null : /^(for|while)\s*\(/.exec(s.slice(i, i + 20));
    if (m) {
      const open = i + m[0].length - 1, [end, semis] = closing(s, open);
      if (end > 0 && m[1] === 'while') { out += `while (__tick() && (${guard(s.slice(open + 1, end))}))`; i = end + 1; continue; }
      if (end > 0 && semis.length === 2) { out += `for (${guard(s.slice(open + 1, semis[0]))}; __tick() && (${guard(s.slice(semis[0] + 1, semis[1])).trim() || 'true'}); ${guard(s.slice(semis[1] + 1, end)).trim()})`; i = end + 1; continue; }
    }
    out += s[i++];
  }
  return out;
}
// a counter to pass as __tick: call reset() before each run
function ticker(limit = 5e6) { let n = 0; const tick = () => { if (++n > limit) { n = 0; throw new Error(`stopped after ${limit.toLocaleString('en')} turns of a loop. Does it end?`); } return true; }; tick.reset = () => { n = 0; }; return tick; }
module.exports = { guard, ticker };
