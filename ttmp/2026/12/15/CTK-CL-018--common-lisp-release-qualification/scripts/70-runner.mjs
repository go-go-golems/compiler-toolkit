import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, revision, withArchive } from './01-archive.mjs';

const script = name => fileURLToPath(new URL(name, import.meta.url));

export function run(cache, file, args = [], visit = () => {}) {
  return withArchive(cache, cwd => {
    const scratch = join(cwd, '.reference');
    mkdirSync(scratch);
    const launcher = join(scratch, 'confine');
    const env = { PATH: '/usr/bin:/bin', HOME: scratch, TMPDIR: scratch, LC_ALL: 'C.UTF-8' };
    const options = { cwd: scratch, env, stdio: ['ignore', 'inherit', 'inherit'] };
    execFileSync('cc', ['-Wall', '-Wextra', '-Werror', script('70-confine.c'), '-o', launcher], options);
    execFileSync(launcher, [], options);
    assert.ok(existsSync(join(scratch, 'allowed')));
    assert.ok(!existsSync(join(cwd, 'forbidden')));
    console.log('ARCHIVE', revision, digest);
    execFileSync(launcher, ['sbcl', '--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger',
      '--script', script(file), ...args], { ...options, cwd });
    return visit(scratch);
  });
}
