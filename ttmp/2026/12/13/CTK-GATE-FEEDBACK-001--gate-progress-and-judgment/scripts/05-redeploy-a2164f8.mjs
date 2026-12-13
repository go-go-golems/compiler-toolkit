// Run once from the reviewed a2164f8 checkout after the remote backups are verified.
// Reuse the normal Gate server commands. Keep SSH connections warm across the short handoff.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const { gateCode } = await import(resolve('tools/gate/src/code.ts'));
const { findRoot, loadConfig } = await import(resolve('tools/gate/load.ts'));
const { SSH, serverCommand } = await import(resolve('tools/gate/src/deploy.ts'));
const config = await loadConfig(findRoot());
const hash = gateCode('tools/gate');
assert.equal(hash, 'b24aba9e4bbc5ff926f50fe2ae62a582415a4433ddc9e946e355b4157820a44f');
assert.equal(config.hash, '6b55bd75cb155a06');
assert.ok(config.files.every(f => !f.local));
const sockets = mkdtempSync('/tmp/ctk-handoff-');
SSH.push('-o','ControlMaster=auto','-o','ControlPath='+sockets+'/%C','-o','ControlPersist=30');
const ssh = (to, command) => execFileSync('ssh',[...SSH.slice(1),to,command],{encoding:'utf8',timeout:30000}).trim();
const backup = 'backups/pre-a2164f8-20261213T2347Z';
const uu = config.hosts.uu.ssh;
const bling = config.hosts.bling.ssh;
const log = message => console.log(new Date().toISOString(), message);
try {
  for (const [host,dir] of [[uu,'ctk-uu'],[bling,'ctk-arm64']]) {
    log(ssh(host, 'cd '+dir+'/gated && test -s '+backup+'/app/deploy.json && test -w app && rsync --version | head -1'));
    execFileSync('ssh',[...SSH.slice(1),'-O','check',host]);
    execFileSync('rsync',['-an','--mkpath','--exclude=node_modules/','--exclude=out/','-e',SSH.join(' '),'tools/gate/',host+':'+dir+'/gated/app/tools/gate/']);
  }
  const ready = ssh(uu, 'cd ctk-uu/gated && test -s '+backup+'/gate.db && test -s '+backup+'/scheduler.json && test "$(cat server.pid)" = 3324090 && kill -0 3324090 && python3 -c "import sqlite3; c=sqlite3.connect(\'file:state/gate.db?mode=ro\',uri=True); print(c.execute(\'select count(*) from jobs where state=? and family=?\',(\'running\',\'bench/timed\')).fetchone()[0])"');
  assert.equal(ready,'0','preflight failed or active timed measurement');
  log('Both rsync probes passed, no timed measurement running. Starting handoff.');
  assert.equal(await serverCommand(['down'],config,undefined,log),0);
  assert.equal(await serverCommand(['up'],config,undefined,log),0);
  log('Server up returned. Expected Gate hash '+hash);
} finally {
  for (const target of [uu,bling]) {
    try {execFileSync('ssh',[...SSH.slice(1),'-O','exit',target]);} catch {}
  }
  try {rmdirSync(sockets);} catch {}
}
