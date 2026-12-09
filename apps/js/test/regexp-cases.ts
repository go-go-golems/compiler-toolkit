// regexp-cases.ts — the cases the regular-expression engine is tested on against node (regexp.test.ts): the census's
// patterns with the subjects the ladder's packages ran them on (test/fixtures/regexp-census.json, made by CTK-JS-006's
// scripts/01-regexp-subjects.cjs) and generated ones; a seeded generator of patterns over the supported grammar
// (design-doc/01 §7.2) with subjects over a small alphabet; and a table of bad patterns and flags (§7.3) with the
// refusals of §5.1.5.

import { readFileSync } from 'node:fs';
import { rng } from './rng.ts';
import type { Rng } from './rng.ts';
import type { Case, Subject } from './regexp-harness.ts';

interface CensusPattern {
  source: string;
  flags: string;
  packages: string[];
  subjects: { s: string; at: number }[];
}
export const CENSUS: CensusPattern[] = JSON.parse(readFileSync(new URL('./fixtures/regexp-census.json', import.meta.url), 'utf8')).patterns;

/** every start when the subject is short, else 0, the given ones, the end, and a few seeded ones */
function startsFor(r: Rng, s: string, given: number[] = []): number[] {
  if (s.length <= 24) return Array.from({ length: s.length + 1 }, (_, i) => i);
  const set = new Set([0, ...given, s.length]);
  for (let i = 0; i < 6; i++) set.add(r.int(s.length + 1));
  return [...set].sort((a, b) => a - b);
}

/** strings of the kinds the packages parse, for patterns the probes built but ran on few inputs */
const SPECIMENS = [
  '', '1.2.3', 'v1.2.3', '=1.2.3', 'v1.2.3-beta.1+build.5', '1.2.3-0', '01.2.3', '1.2', '1.x', '1.2.*', '*', 'x', 'X',
  '>=1.2.3 <2.0.0', '~1.2.3', '~>1.2', '^1.2.3', '^0.0.1', '1.2.3 - 2.3.4', '>1.0.0 || <0.5', ' 1.2.3 ', '1.2.3.4',
  '1.2.3-alpha.beta.gamma', '1.2.3+0123', '999999999999999999.1.1', '1.2.3-rc.1-x', '< 1.2.3', '>= 1.2', 'not a version',
  'src/a.js', 'src/x/y/b.ts', 'lib/c.js', 'src/.hidden/a.js', 'README.md', '.md', 'a.b.c', '**/*.{js,ts}', '!(a|b)',
  'break', 'enum', 'await', 'interface', 'let', 'yield', 'static', 'implements', 'constructor', 'Latin', 'Greek',
  'Script', 'General_Category', 'Alphabetic', 'ASCII', 'Basic_Emoji', 'Lu', 'Nd', 'xé', 'ℵ', '中文',
  'ª', 'ˁ', '̀', 'a‌b', '$foo', '_bar', 'foo bar', 'line1\nline2\r\nline3 x', "'quoted' and \"double\"",
  '/* comment */ x', '// line\ny', '<div class="a">&amp;</div>', 'a-b_c:d.e', 'Hello', 'Max-Age=3600', 'foo=bar; Path=/',
  '100ms', '2 days', '1.5h', '-3 weeks', '10 YRS', '.5s', '3', 'abc', 'aBc', '\t\v\f  ﻿', '\u0000\u001f\u007f',
];

/** the census's patterns, each with its recorded subjects and generated ones */
export function censusCases(seed: number): Case[] {
  const r = rng(seed);
  const pool = [...new Set(CENSUS.flatMap(p => p.subjects.map(x => x.s)).filter(s => s.length <= 80))];
  return CENSUS.map((p, i) => {
    const subjects: Subject[] = p.subjects.map(x => ({ s: x.s, starts: startsFor(r, x.s, [x.at]) }));
    const alphabet = [...new Set([...p.source, 'a', '0', ' ', '\n', 'é', '中', '.', '-'])];
    const extra = new Set<string>();
    for (let k = 0; k < 6; k++) extra.add(r.pick(SPECIMENS));
    for (let k = 0; k < 4 && pool.length; k++) extra.add(r.pick(pool));
    for (let k = 0; k < 6; k++) {
      let s = '';
      const n = r.pick([0, 1, 3, 8, 20, 64]);
      for (let j = 0; j < n; j++) s += r.pick(alphabet);
      extra.add(s);
    }
    for (const s of extra) subjects.push({ s, starts: startsFor(r, s) });
    return { pattern: p.source, flags: p.flags, subjects, origin: `census ${i} (${p.packages.join(',')})` };
  });
}

// ---------------------------------------------------------------- generated patterns (§7.2)
const LITERALS = ['a', 'b', 'c', 'A', 'B', '0', '1', '-', '_', ' ', 'é', 'É', 'ſ', 'K', 'k', 'K', 's', 'S', ']', '}', '{'];
const SUBJECT_UNITS = ['a', 'b', 'c', 'A', 'B', 'C', '0', '1', '-', '_', ' ', '\n', 'é', 'É', 'ſ', 'K', 'k', 'K', 's', 'S', ' ', '{', '}'];
const ESCAPES = ['\\d', '\\D', '\\w', '\\W', '\\s', '\\S', '\\n', '\\t', '\\x61', '\\u0062', '\\0', '\\cA', '\\.', '\\-', '\\/', '\\k', '\\p', '\\8', '\\101', '\\x4', '\\u12', '\\c', '\\c1', '\\400', '\\377', '\\777', '\\08', '\\39'];
const CLASS_ITEMS = ['a', 'b', 'z', 'A', 'Z', '0', '9', '-', '_', ' ', 'é', 'ſ', 'a-c', 'A-C', '0-1', 'a-z', '\\d', '\\w', '\\s', '\\W', '\\D', '\\b', '\\n', '\\x41', '\\c1', '\\-', 'k-k', 'À-ÿ', ']'];

function quantifier(r: Rng): string {
  const q = r.pick(['*', '+', '?', '{0}', '{1}', '{2}', '{0,1}', '{1,}', '{0,2}', '{1,3}', '{2,}', '{3,1}']);
  return q + (r.int(3) === 0 ? '?' : '');
}

function atom(r: Rng, depth: number): string {
  const k = r.int(depth > 0 ? 10 : 6);
  switch (k) {
    case 0:
    case 1:
      return r.pick(LITERALS);
    case 2:
      return r.int(3) === 0 ? '.' : r.pick(ESCAPES);
    case 3: {
      const items = Array.from({ length: 1 + r.int(3) }, () => r.pick(CLASS_ITEMS));
      return `[${r.int(4) === 0 ? '^' : ''}${items.join('')}]`;
    }
    case 4:
      return `\\${1 + r.int(3)}`;
    case 5:
      return r.pick(['^', '$', '\\b', '\\B']);
    case 6:
    case 7:
      return `(${disjunction(r, depth - 1)})`;
    case 8:
      return `(?:${disjunction(r, depth - 1)})`;
    default:
      return `(?${r.pick(['=', '!'])}${disjunction(r, depth - 1)})`;
  }
}

function disjunction(r: Rng, depth: number): string {
  const alts = 1 + (r.int(3) === 0 ? 1 + r.int(2) : 0);
  const out: string[] = [];
  for (let a = 0; a < alts; a++) {
    let s = '';
    const terms = r.int(4);
    for (let t = 0; t < terms; t++) {
      const x = atom(r, depth);
      s += x + (r.int(3) === 0 && !['^', '$', '\\b', '\\B'].includes(x) ? quantifier(r) : '');
    }
    out.push(s);
  }
  return out.join('|');
}

export function generatedCases(seed: number, count: number): Case[] {
  const r = rng(seed);
  const cases: Case[] = [];
  for (let i = 0; i < count; i++) {
    const pattern = disjunction(r, 1 + r.int(3));
    const flags = ['g', 'i', 'm', 's', 'y'].filter(() => r.int(4) === 0).join('');
    const subjects: Subject[] = [];
    for (let k = 0; k < 4; k++) {
      let s = '';
      const n = r.int(11);
      for (let j = 0; j < n; j++) s += r.pick(SUBJECT_UNITS);
      subjects.push({ s, starts: startsFor(r, s) });
    }
    cases.push({ pattern, flags, subjects, origin: `generated ${seed}/${i}` });
  }
  return cases;
}

// ---------------------------------------------------------------- errors and refusals (§7.3, §5.1.5)
const BAD = [
  '(', ')', 'a)', '(a))', '(?', '(?x)', '(?i:a)', '(?<', '(?<a', '(?<1>a)', '(?<>a)', '[', '[a', '[a-', '[^', '[\\', 'a\\', '\\',
  '*', '+a', '?', 'a**', 'a*+', 'a+*?', 'a???', 'a{2,1}', 'a{2,1}?', '{1}', '{1,}', '{1,2}', 'x{2}{3}', '^*', '$+', '\\b*',
  '\\B{2}', '[z-a]', '[\\x62-\\x61]', '[b-a-c]', 'a|*', '(|*)', '((a)', '(?:a', '(?=a', '(?!', 'a{99999999999,1}',
  '[\\d-a]', '(?=a)*', '(?!a){2}', 'a{1', 'a{1,', 'a{,5}', '{', '}', ']', '{a}', 'a{99999999999}', '\\c', '[\\c1]', '\\u{41}',
  '\\x4g', '\\08', '\\1(a)', '(a)\\2', '\\k<a>', '\\p{L}', '[]', '[^]', 'a{2,3}{', '(*)', '(?:)', '(?:|)', 'a|', '|',
];
const BAD_FLAGS = ['q', 'gg', 'uv', 'iI', 'G', 'gimsyx', ' '];

export function errorCases(): Case[] {
  const cases: Case[] = [];
  for (const pattern of BAD) cases.push({ pattern, flags: '', subjects: [{ s: 'a', starts: [0, 1] }], origin: 'errors' });
  for (const pattern of ['(', 'a{2,1}', '[z-a]']) cases.push({ pattern, flags: 'gi', subjects: [], origin: 'errors' });
  for (const flags of BAD_FLAGS) cases.push({ pattern: 'a', flags, subjects: [], origin: 'flags' });
  cases.push({ pattern: '\n(', flags: 'm', subjects: [], origin: 'errors' });
  cases.push({ pattern: 'é中(', flags: '', subjects: [], origin: 'errors' });
  // the refusals: V8's form, the feature named
  const refuse = (pattern: string, flags: string, reason: string): Case => ({ pattern, flags, subjects: [], refused: `Invalid regular expression: /${pattern}/${flags}: ${reason}`, origin: 'refusals' });
  cases.push(refuse('(?<=a)b', '', 'Lookbehind is not supported by this engine'));
  cases.push(refuse('(?<!a)b', 'g', 'Lookbehind is not supported by this engine'));
  cases.push(refuse('(?<name>a)', '', 'Named capture groups is not supported by this engine'));
  cases.push(refuse('a', 'u', "The 'u' flag is not supported by this engine"));
  cases.push(refuse('a', 'v', "The 'v' flag is not supported by this engine"));
  cases.push(refuse('a', 'dg', "The 'd' flag is not supported by this engine"));
  const deep = '('.repeat(300) + ')'.repeat(300);
  cases.push(refuse(deep, '', 'Regular expression too large'));
  // 256 levels are accepted, as node accepts them
  const ok = '(?:'.repeat(256) + 'a' + ')'.repeat(256);
  cases.push({ pattern: ok, flags: '', subjects: [{ s: 'xa', starts: [0, 1, 2] }], origin: 'depth 256' });
  return cases;
}

/** a few cases that need a large backtracking stack: the matcher's stack (64 frames at first) is replaced by larger
 * ones and the match run again (design-doc/01 §5.1.4). `n` pairs of "ab": a failing search is quadratic in it */
export function stackCases(n = 3000): Case[] {
  const ab = 'ab'.repeat(n);
  return [
    { pattern: '(?:a|b)*c', flags: '', subjects: [{ s: ab + 'c', starts: [0, 1, n] }, { s: ab, starts: [0] }], origin: 'stack' },
    { pattern: '((a)|(b))*?c', flags: '', subjects: [{ s: ab + 'c', starts: [0, 2] }], origin: 'stack' },
    { pattern: '(x+x+)+y', flags: '', subjects: [{ s: 'x'.repeat(12), starts: [0] }], origin: 'stack' },
  ];
}

/** fixed cases for corners the generator reaches rarely: found by planted faults the generated cases missed (the
 * diary's step 4): backreferences under i whose text differs from the capture only in case, and legacy octal escapes
 * at the three-digit limit (below 256: \377 is one unit, \400 is \40 then 0) */
export function cornerCases(): Case[] {
  const all = (s: string): Subject => ({ s, starts: Array.from({ length: s.length + 1 }, (_, i) => i) });
  const c = (pattern: string, flags: string, ...subjects: string[]): Case => ({ pattern, flags, subjects: subjects.map(all), origin: 'corners' });
  return [
    c('(a)\\1', 'i', 'aA', 'Aa', 'aa', 'ab'),
    c('(ab)\\1', 'i', 'abAB', 'ABab', 'abAb', 'abAC'),
    c('(\u00e9)\\1', 'i', '\u00e9\u00c9', '\u00c9\u00e9', '\u00e9e'),
    c('(\u017f)\\1', 'i', '\u017fs', '\u017fS', '\u017f\u017f'),
    c('(k)\\1', 'i', 'kK', 'k\u212a'),
    c('\\377', '', '\u00ff', '\u00ff0', 'x'),
    c('\\400', '', ' 0', '\u0100', '\u0100 '),
    c('\\777', '', '?7', '\u01ff'),
    c('[\\400]', '', ' ', '0', '\u0100'),
    c('\\101\\0101', '', 'AA', 'A\u00081'),
  ];
}
