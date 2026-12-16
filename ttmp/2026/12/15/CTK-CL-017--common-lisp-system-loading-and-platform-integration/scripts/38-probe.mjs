import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const [path,work] = process.argv.slice(2), out = join(work,'probe');
execFileSync('cc', ['-std=gnu11', '-O0', '-I',path, '-DSQLITE_TEMP_STORE=3', '-DSQLITE_OMIT_LOAD_EXTENSION',
  fileURLToPath(new URL('38-probe.c',import.meta.url)), join(path,'sqlite3.c'), '-lm', '-pthread', '-o',out],
  {stdio:'inherit'});
execFileSync(out, [], {stdio:'inherit'});
