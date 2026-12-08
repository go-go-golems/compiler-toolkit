// 01-pr-changes.ts — the changed files of the pull requests of 2026-12-07, for the planner's tests
// (tools/gated/test/fixtures/prs-2026-12-07.json). Each case is a merge commit's second parent against its first
// (from their merge base), or a branch head against the main it started from (phase 4c, PR #27, and its parts).
//
//   node ttmp/2026/12/07/CTK-029--*/scripts/01-pr-changes.ts [--check]
//
// --check compares with the fixture instead of writing it (tools/gated/test/plan.test.ts does the same in a git
// checkout that has these commits).

import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { PR_CASES, pullRequestChanges } from '../../../../../../tools/gated/test/prs.ts';

const repo = resolve(fileURLToPath(import.meta.url), '../../../../../../..');
const out = resolve(repo, 'tools/gated/test/fixtures/prs-2026-12-07.json');
const data = pullRequestChanges(repo, PR_CASES);
const text = `${JSON.stringify(data, null, 1)}\n`;
if (process.argv.includes('--check')) {
  const same = readFileSync(out, 'utf8') === text;
  console.log(same ? 'the fixture matches git' : 'the fixture differs from git');
  process.exitCode = same ? 0 : 1;
} else {
  writeFileSync(out, text);
  console.log(`${out}: ${data.map(d => `${d.name} ${d.files.length} files`).join(', ')}`);
}
