// Register a pinned upstream suite without invoking RT's test runner.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ansiCases } from '../../../../../../apps/common-lisp/test/ansi.ts';

const { repository, revision } = JSON.parse(readFileSync(new URL('../../CTK-CL-002--cross-function-common-lisp-values-and-exits/scripts/ansi.json', import.meta.url)));
const sha = '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9';
const fetch = process.argv[2] === '--fetch';
const dir = join(fetch ? (await import('../../../../../../apps/wasm/src/spec/data.ts')).thirdParty() : process.argv[2], 'archives');
const archive = join(dir, 'ansi-test-' + revision + '.tar.gz');
function verify(file) {
  const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (actual !== sha) throw new Error('ANSI archive digest mismatch ' + actual);
}
if (fetch && !existsSync(archive)) {
  mkdirSync(dir, { recursive: true });
  const temp = archive + '.part-' + process.pid;
  execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '-o', temp,
    'https://codeload.github.com/' + repository + '/tar.gz/' + revision]);
  verify(temp);
  renameSync(temp, archive);
}
verify(archive);
if (!fetch) {
  const cwd = mkdtempSync(join(tmpdir(), 'ctk-ansi-'));
  try {
    execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', cwd]);
    const version = execFileSync('sbcl', ['--version'], { encoding: 'utf8' }).trim();
    execFileSync('sbcl', ['--no-sysinit', '--no-userinit', '--disable-debugger', '--script',
      join(import.meta.dirname, 'registry.lisp')], { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
    const selected = new Set(ansiCases.map(c => c.name.toUpperCase()));
    if (selected.size !== ansiCases.length) throw new Error('Duplicate translation');
    const lines = readFileSync(join(cwd, 'inventory.tsv'), 'utf8').trimEnd().split('\n');
    const counts = {}, chapters = {}, rows = [];
    for (const line of lines) {
      const [file, state, name] = line.split('\t');
      const chapter = file.split('/')[0];
      counts[state] = (counts[state] ?? 0) + 1;
      const group = chapters[chapter] ??= { registered: 0, translated: 0 };
      group.registered++;
      const translated = chapter === 'data-and-control-flow' && selected.delete(name);
      if (translated) group.translated++;
      rows.push(line + '\t' + (translated ? 'translated' : 'unattempted'));
    }
    if (selected.size) throw new Error('Missing upstream IDs ' + [...selected].join(', '));
    if (process.argv[3]) writeFileSync(process.argv[3], 'file\tupstream\tname\tctk\n' + rows.join('\n') + '\n');
    console.log(JSON.stringify({ repository, revision, version, registered: lines.length, counts,
      translated: ansiCases.length, unattempted: lines.length - ansiCases.length, chapters }, null, 2));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
