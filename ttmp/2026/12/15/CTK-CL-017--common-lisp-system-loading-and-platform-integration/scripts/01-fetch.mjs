// The versions, sizes and SHA-256 hashes are the upstream archives listed by
// the Debian .dsc files in 01-systems.json. Keep every external source out of git.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { thirdParty } from '../../../../../../apps/wasm/src/spec/data.ts';

const bytes = readFileSync(new URL('01-systems.json',import.meta.url));
const packages = JSON.parse(bytes);
const hash = b => createHash('sha256').update(b).digest('hex');
const output = join(thirdParty(),'ctk-lisp-systems-'+hash(bytes));
if (!existsSync(output)) {
  mkdirSync(thirdParty(),{recursive:true});
  const dir = mkdtempSync(output+'-');
  try {
    for (const [name,pin] of Object.entries(packages)) {
      const destination = join(dir,name);
      mkdirSync(destination);
      const archive = execFileSync('curl', ['-fsSL','--proto','=https','--proto-redir','=https',
        '--retry','2','--max-filesize',String(pin.bytes),pin.url],{ maxBuffer:pin.bytes });
      if (archive.length !== pin.bytes || hash(archive) !== pin.sha256) throw Error('archive mismatch for '+name);
      const decompress = pin.url.endsWith('.xz') ? '-J' : pin.url.endsWith('.bz2') ? '-j' : '-z';
      execFileSync('tar',[decompress,'-xf','-','--strip-components=1','--no-same-owner','--no-same-permissions','-C',destination], {input:archive});
      console.log(name,pin.sha256,readdirSync(destination).length);
    }
    renameSync(dir,output);
  } finally { if (existsSync(dir)) rmSync(dir,{recursive:true}); }
}
console.log(output);
