// 03-planted-faults.ts — plant faults in apps/js/runtime/regexp.rtq one at a time and check that the differential
// cases of apps/js/test/regexp.test.ts find each (design-doc/01 §7; the brief: "planted faults must fail the tests").
//
//   cd apps/js && node --conditions=ctk-source ../../ttmp/2026/12/08/CTK-JS-006--…/scripts/03-planted-faults.ts [engine]
//
// Run it detached (setsid nohup … > file): the first run, attached to a shell that went away, died with fault 1
// planted and no restore (diary step 3); a backup now guards against that.
//
// Each fault is a textual replacement in the rtq source, which is restored afterwards (also on an error). The cases are
// the test's (census, 600 generated, errors, stack), on one engine (wasm by default). Prints, per fault, how many
// lines differ from node and the first difference.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { RUNTIME_DIR } from '../../../../../../apps/js/src/rtq/sources.ts';
import { differences } from '../../../../../../apps/js/test/regexp-harness.ts';
import { censusCases, cornerCases, errorCases, generatedCases, stackCases } from '../../../../../../apps/js/test/regexp-cases.ts';

const FILE = join(RUNTIME_DIR, 'regexp.rtq');
const FAULTS: { name: string; from: string; to: string }[] = [
  { name: 'empty check never fails (CHECK_PROGRESS)', from: 'if (pos == ReWord(st, ReWord(prog, pc + 1)) && (counter < 0', to: 'if (false && pos == ReWord(st, ReWord(prog, pc + 1)) && (counter < 0' },
  { name: 'non-ASCII canonicalization off (the case table unused)', from: 'const v: int32 = ToUpperUnit(u);', to: 'const v: int32 = u;' },
  { name: 'negative lookahead acts as positive', from: '        kind = 2;\n', to: '        kind = 1;\n' },
  { name: "a class's last range ignored (binary search bound)", from: '  let hi: int32 = n - 1;\n  while (lo <= hi) {\n    const mid: int32 = (lo + hi) >> 1;\n    if (u < ReWord(a, at + 2 * mid))', to: '  let hi: int32 = n - 2;\n  while (lo <= hi) {\n    const mid: int32 = (lo + hi) >> 1;\n    if (u < ReWord(a, at + 2 * mid))' },
  { name: 'backreference with i compares exactly', from: 'if (a != b && (op == OpBackref() || Canonicalize(a) != Canonicalize(b)))', to: 'if (a != b)' },
  { name: 'stack overflow retried from p + 1 instead of p', from: '      st = AllocateWords(size, 0);\n      continue;', to: '      st = AllocateWords(size, 0);\n      p = p + 1;\n      continue;' },
  { name: 'message typo: Unterminated group', from: '"Unterminated group"', to: '"Unterminated groups"' },
  { name: 'legacy octal takes three digits up to 0777', from: 'if (v < 32 && ReIsOctalDigit(RePeek(c)))', to: 'if (v < 64 && ReIsOctalDigit(RePeek(c)))' },
  { name: "quantified group's captures not reset per iteration", from: 'const captures: bool = resetTo > resetFrom;', to: 'const captures: bool = false && resetTo > resetFrom;' },
  { name: 'counted loop greedy and lazy swapped', from: '} else if (ReWord(prog, pc + 4) == 0) {', to: '} else if (ReWord(prog, pc + 4) == 1) {' },
  { name: 'm flag ignored for ^', from: 'if (pos == 0 || (op == OpLineStartM() && ReIsLineTerminator(SeqCharAt(s, pos - 1)))) {', to: 'if (pos == 0) {' },
  { name: 'backreference \\n to a group past the count taken as a backreference', from: '    if (n <= c.captureTotal) {', to: '    if (n <= c.captureTotal + 1) {' },
];

const engine = (process.argv[2] ?? 'wasm') as 'wasm' | 'native' | 'mid';
const one = process.argv[3] === '--fault' ? Number(process.argv[4]) : null;
// --only i,j: plant only these faults (a rerun of the ones a run missed)
const only = process.argv[3] === '--only' ? process.argv[4].split(',').map(Number) : null;

if (one !== null) {
  // a child: the fault is planted by the parent; run the cases and print the line
  const f = FAULTS[one];
  const cases = [...censusCases(20261208), ...generatedCases(20261208, 600), ...errorCases().filter(c => !c.pattern.startsWith('(?i:')), ...cornerCases(), ...stackCases()];
  let line: string;
  try {
    const r = differences(cases, engine);
    line = `${r.mismatches.length ? 'CAUGHT' : 'MISSED'} ${f.name}: ${r.mismatches.length}${r.mismatches.length > 20 ? '+' : ''} differences${r.code ? `, exit ${r.code}` : ''}; first: ${r.mismatches[0] ?? '-'}`;
  } catch (e) {
    line = `CAUGHT ${f.name}: the run failed: ${(e as Error).message.split('\n')[0]}`;
  }
  console.log(line.slice(0, 400));
} else {
  // the parent: plant each fault, run a child with a time limit (a fault can make a match loop forever: a hang is a
  // test that never passes), restore
  const BACKUP = `${FILE}.planted-faults-backup`;
  if (existsSync(BACKUP)) {
    writeFileSync(FILE, readFileSync(BACKUP, 'utf8'));
    console.log('restored regexp.rtq from the backup a previous run left');
  }
  const original = readFileSync(FILE, 'utf8');
  writeFileSync(BACKUP, original);
  try {
    FAULTS.forEach((f, k) => {
      if (only && !only.includes(k)) return;
      if (!original.includes(f.from)) throw new Error(`fault "${f.name}": the text to replace is not in regexp.rtq`);
      writeFileSync(FILE, original.replace(f.from, f.to));
      const r = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), engine, '--fault', String(k)], { encoding: 'utf8', timeout: 180_000 });
      if (r.error || r.signal) console.log(`CAUGHT ${f.name}: no result in 180 s (the matcher does not end: a hang)`);
      else console.log((r.stdout.trim() || `CAUGHT ${f.name}: exit ${r.status}: ${r.stderr.trim().split('\n').pop()}`).slice(0, 400));
    });
  } finally {
    writeFileSync(FILE, original);
    unlinkSync(BACKUP);
  }
}
