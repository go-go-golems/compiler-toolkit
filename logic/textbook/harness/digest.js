// digest.js N [full,…]: what a reader has behind them when chapter N begins, as text: for each earlier chapter its promise, sections,
// defined terms with the sentence that defines them, key points and API. Chapters named in the second argument are left out (they are given in full).
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..'), N = +process.argv[2], skip = (process.argv[3] || '').split(',').map(Number);
const from = process.argv[4] ? process.argv[4].split(',').map(Number) : null, out = [];
for (let n = 1; n < N; n++) {
  const f = path.join(R, `chapters/${n}.md`); if (!fs.existsSync(f) || skip.includes(n) || (from && !from.includes(n))) continue; const md = fs.readFileSync(f, 'utf8');
  const title = md.match(/^# (.*)$/m)[1], lead = md.split(/\n\n/)[1].replace(/\n/g, ' '), secs = [...md.matchAll(/^## (.*)$/gm)].map((m) => m[1]).filter((s) => /^\d/.test(s));
  const defs = []; let sec = ''; for (const b of md.replace(/^```[\s\S]*?^```$/gm, '').split(/\n\n|\n(?=- )/)) { const h = b.match(/^## (\S+)/); if (h) sec = h[1]; if (/^(\*\*(Figure|Interactive)|>|<!--|#|\|)/.test(b.trim())) continue; for (const m of b.matchAll(/\*\*([^*]+)\*\*/g)) { const flat = b.replace(/\n/g, ' '), at = flat.indexOf(m[0]); const s0 = Math.max(0, flat.lastIndexOf('. ', at) + 1), s1 = flat.indexOf('. ', at); defs.push(`- **${m[1]}** (§${sec}): ${flat.slice(s0, s1 < 0 ? undefined : s1 + 1).replace(/\*\*/g, '').trim()}`); } }
  const part = (h) => { const i = md.indexOf(h); if (i < 0) return ''; const j = md.indexOf('\n## ', i + 5); return md.slice(md.indexOf('\n', i), j < 0 ? undefined : j).trim(); };
  const api = (md.match(/^## [\d.]+ Toward a reusable API\n+([\s\S]*?)(?=\n<!--|\n## )/m) || [])[1] || '';
  out.push(`# Chapter ${n}. ${title}\n\n${lead}\n\nSections: ${secs.join('; ')}\n\nTerms defined, each with its sentence:\n${defs.join('\n')}\n\nKey points:\n${part('## Key points')}\n\nAPI:\n${api.trim()}`);
}
console.log(out.join('\n\n---\n\n'));
