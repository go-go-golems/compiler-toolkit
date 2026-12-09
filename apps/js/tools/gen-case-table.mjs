// gen-case-table.mjs — the case mapping of code units, from the node that runs it (the pinned v22.23.5), to
// runtime/case.rtq: the one table that String.prototype.toUpperCase and toLowerCase (runtime/strmethods.rtq) and the
// regular expressions' Canonicalize (runtime/regexp.rtq) read.
//
//   node tools/gen-case-table.mjs runtime/case.rtq      (under _third_party/node-v22.23.5-linux-x64/bin/node)
//
// Four tables, each an rtq string constant:
//   - CaseUpperTable, CaseLowerTable: the code units whose toUpperCase (toLowerCase) is one code unit other than
//     themselves, as runs of 4 code units (from, to, delta, stride), sorted by from: a unit c with from <= c <= to and
//     (c - from) % stride == 0 maps to (c + delta) & 0xFFFF; the units in between map to themselves;
//   - CaseUpperSpecial, CaseLowerSpecial: the units whose mapping is longer than one code unit (ß → SS, İ → i̇), as
//     entries of 4 code units (unit, then the mapping padded with 0; no mapping is longer than three), sorted by unit.
// Not in the tables: context (the final sigma: toLowerCase maps Σ to ς at a word's end) and the supplementary planes
// (a surrogate pair maps as two units), which strmethods.rtq does not do.
//
// Canonicalize (ECMA-262 §22.2.2.7.3, without u) is the upper table with one rule: a non-ASCII unit that would map to
// an ASCII one stays (ſ, ı). Checks, before writing: the tables reproduce node's toUpperCase and toLowerCase of every
// code unit; Canonicalize is idempotent (the regular expressions' class compiler relies on it); and node's own /c/i
// matches exactly the units of c's canonical class among its case relatives.
import { writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
  console.error('usage: gen-case-table.mjs <case.rtq>');
  process.exit(2);
}
if (process.version !== 'v22.23.5') console.error(`warning: ${process.version}, not the pinned v22.23.5`);

const N = 65536;
const unit = c => String.fromCharCode(c);
const single = (c, s) => (s.length === 1 ? s.charCodeAt(0) : c);
const UP = new Uint16Array(N);
const LO = new Uint16Array(N);
const special = { upper: [], lower: [] };
for (let c = 0; c < N; c++) {
  const u = unit(c).toUpperCase();
  const l = unit(c).toLowerCase();
  UP[c] = single(c, u);
  LO[c] = single(c, l);
  for (const [k, s] of [['upper', u], ['lower', l]]) {
    if (s.length === 1) continue;
    if (s.length > 3) throw new Error(`U+${c.toString(16)}: a ${k} mapping of ${s.length} units`);
    special[k].push([c, ...[...Array(3)].map((_, i) => (i < s.length ? s.charCodeAt(i) : 0))]);
  }
}

// Canonicalize, from the upper table
const canon = c => (c >= 128 && UP[c] < 128 ? c : UP[c]);
const C = new Uint16Array(N);
for (let c = 0; c < N; c++) C[c] = canon(c);
for (let c = 0; c < N; c++) if (C[C[c]] !== C[c]) throw new Error(`Canonicalize is not idempotent at U+${c.toString(16)}`);
const classes = new Map();
for (let c = 0; c < N; c++) {
  if (!classes.has(C[c])) classes.set(C[c], []);
  classes.get(C[c]).push(c);
}
const esc = c => `\\u${c.toString(16).padStart(4, '0')}`;
let checked = 0;
for (let c = 0; c < N; c++) {
  const relatives = new Set([c, ...classes.get(C[c])]);
  for (const d of [UP[c], LO[c]]) for (const e of classes.get(C[d])) relatives.add(e);
  const re = new RegExp(`^${esc(c)}$`, 'i');
  for (const d of relatives) {
    if (re.test(unit(d)) !== (C[c] === C[d])) throw new Error(`node disagrees: /${esc(c)}/i on U+${d.toString(16)}`);
    checked++;
  }
}

/** runs (from, to, delta, stride) of a mapping: runs of one delta, then single units two apart merged into stride 2 */
function runsOf(M) {
  const runs = [];
  let prev = null;
  for (let c = 0; c < N; c++) {
    const d = (M[c] - c) & 0xffff;
    if (d === 0) {
      prev = null;
      continue;
    }
    if (prev && prev.to === c - 1 && prev.d === d) prev.to = c;
    else runs.push((prev = { from: c, to: c, d, stride: 1 }));
  }
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && r.from === r.to && last.d === r.d && (last.stride === 2 || last.from === last.to) && r.from === last.to + 2) {
      last.to = r.from;
      last.stride = 2;
    } else merged.push({ ...r });
  }
  const apply = c => {
    for (const r of merged) if (c >= r.from && c <= r.to && (c - r.from) % r.stride === 0) return (c + r.d) & 0xffff;
    return c;
  };
  for (let c = 0; c < N; c++) if (apply(c) !== M[c]) throw new Error(`a run table is wrong at U+${c.toString(16)}`);
  return merged;
}
const upper = runsOf(UP);
const lower = runsOf(LO);
// the tables give node's mappings back (the specials whole, the others unit by unit)
const map = (c, M, sp) => {
  const e = sp.find(x => x[0] === c);
  return e ? String.fromCharCode(...e.slice(1).filter(x => x !== 0)) : unit(M[c]);
};
for (let c = 0; c < N; c++) {
  if (map(c, UP, special.upper) !== unit(c).toUpperCase()) throw new Error(`toUpperCase differs at U+${c.toString(16)}`);
  if (map(c, LO, special.lower) !== unit(c).toLowerCase()) throw new Error(`toLowerCase differs at U+${c.toString(16)}`);
}

const constant = units => {
  const lines = [];
  for (let i = 0; i < units.length; i += 16) lines.push(units.slice(i, i + 16).map(esc).join(''));
  return `"${lines.join('')}"`;
};
const macro = (name, comment, count, units) => `// ${comment}
macro ${name}Count(): int32 {
  return ${count};
}
macro ${name}(): String {
  return ${constant(units)};
}
`;
const runUnits = rs => rs.flatMap(r => [r.from, r.to, r.d, r.stride]);
const text = `// case.rtq — GENERATED by tools/gen-case-table.mjs under node ${process.version}; do not edit.
// The case mapping of code units: toUpperCase's and toLowerCase's simple mappings as runs (from, to, delta, stride),
// sorted by from: a unit c with from <= c <= to and (c - from) % stride == 0 maps to (c + delta) & 0xFFFF. The mappings
// longer than one unit as entries (unit, up to three units, padded with 0), sorted. Read by strmethods.rtq (ToUpperUnit,
// ToLowerUnit, MapCase) and regexp.rtq (Canonicalize: the upper table, a non-ASCII unit never mapping to ASCII). Checked
// against node's toUpperCase and toLowerCase on every code unit, and its /c/i on ${checked} pairs (${classes.size}
// canonical classes).

${macro('CaseUpperTable', `toUpperCase: ${upper.length} runs`, upper.length, runUnits(upper))}
${macro('CaseLowerTable', `toLowerCase: ${lower.length} runs`, lower.length, runUnits(lower))}
${macro('CaseUpperSpecial', `toUpperCase longer than one unit: ${special.upper.length} entries`, special.upper.length, special.upper.flat())}
${macro('CaseLowerSpecial', `toLowerCase longer than one unit: ${special.lower.length} entries`, special.lower.length, special.lower.flat())}`;
writeFileSync(out, text);
console.log(`upper ${upper.length} runs, lower ${lower.length} runs, specials ${special.upper.length} upper, ${special.lower.length} lower; checked ${checked} pairs against node's /c/i`);
