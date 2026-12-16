import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNodeAddon } from '@go-go-golems/ctk-run/native';

const path = resolve(process.argv[2]), dir = mkdtempSync('/tmp/ctk-ffi-probe-');
try {
  const target = buildNodeAddon(join(dir,'probe.node'), [
    '-O0', '-I',path, '-DSQLITE_TEMP_STORE=3', '-DSQLITE_OMIT_LOAD_EXTENSION',
    fileURLToPath(new URL('35-node.c',import.meta.url)),join(path,'sqlite3.c'),'-lm','-pthread',
  ]);
  const probe = createRequire(import.meta.url)(target);
  const received = [];
  const check = () => probe(-(1n<<63n),Uint8Array.of(0,255),(...row) => { received.push(row); return 1; });
  assert.equal(check(),'3.54.1');
  assert.deepEqual(received,[['水','',null]]);
  console.log('SQLite 3.54.1 on',process.arch,'Node-API external tag, signed i64, octets and UTF-8 OK');
  console.log('One scoped JS row, SQLITE_ABORT, subsequent successful query and close OK');
} finally { rmSync(dir,{recursive:true}); }
