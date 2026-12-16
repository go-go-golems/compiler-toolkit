import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { digest, withArchive } from './01-archive.mjs';

withArchive(process.argv[2], cwd => {
  console.log('ARCHIVE', digest);
  const script = fileURLToPath(new URL('./88-oracle.lisp', import.meta.url));
  execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger',
    '--script', script], { cwd, stdio: ['ignore', 'inherit', 'inherit'] });
});
