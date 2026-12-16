// A complete private tree, including non-Lisp fixtures. This path can run
// gclload1 on the arm64 executor without starting the SBCL registrar.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryFiles } from '@go-go-golems/ctk-common-lisp';
import { memFS } from '@go-go-golems/ctk-run/wasi';

export const revision = 'b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b';
export const digest = '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9';

// Both the CTK memory filesystem and the SBCL oracle import the same
// reviewed bytes. The visitor runs synchronously while its tree exists.
export function withArchive(cache, visit) {
  const file = join(cache,'archives','ansi-test-'+revision+'.tar.gz');
  const raw = readFileSync(file);
  assert.equal(createHash('sha256').update(raw).digest('hex'),digest);
  const dir = mkdtempSync(join(tmpdir(),'ctk-rt-'));
  try {
    execFileSync('tar',['-xzf','-','--strip-components=1','-C',dir],{input:raw});
    return visit(dir);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

export function filesystem(cache, report=console.log) {
  return withArchive(cache, dir => {
    // The plain WASI tree has no mtime. Import files through the real Lisp
    // provider so compile-and-load sees the time of each initial write.
    const fs = memoryFiles(memFS());
    let count = 0;
    function collect(prefix) {
      for (const entry of readdirSync(join(dir,prefix),{withFileTypes:true})) {
        const path = prefix+entry.name;
        if (entry.isDirectory()) {
          fs.mkdir(path.split('/'));
          collect(path+'/');
        }
        else {
          assert(entry.isFile(),path);
          const contents = readFileSync(join(dir,path));
          const handle = fs.open(path.split('/'),{input:false,output:true,exists:'ERROR',missing:'CREATE'});
          try { handle.write(0,contents); } finally { handle.close(false); }
          count++;
        }
      }
    }
    collect('');
    report('TREE',digest,count);
    return fs;
  });
}
