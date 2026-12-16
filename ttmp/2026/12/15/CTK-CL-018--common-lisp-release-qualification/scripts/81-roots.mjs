// Independent reader of the expected production installation. This fixed set
// is intentional: a new edge in the producer must also be reviewed here.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const expected = new Map([
  ['ctk-common-lisp','apps/common-lisp'], ['compiler-toolkit','packages/toolkit'],
  ['ctk-mid','packages/mid'], ['ctk-run','packages/run'],
  ['ctk-backend','packages/backend'], ['rv32','packages/rv32'],
].map(([name,dir]) => ['@go-go-golems/'+name,dir]));
const app = 'apps/common-lisp';
const stage = app+'/scripts/stage.ts';
const read = path => readFileSync(path,'utf8');
const obj = path => JSON.parse(read(path));
const sha = data => createHash('sha256').update(data).digest('hex');
const versions = () => Object.fromEntries(Array.from(expected, ([name,dir]) => [name, obj(join(dir,'package.json')).version]));
const options = (r,cwd) => ({ cwd, env:r.env, encoding:'utf8' });
const run = (r,cwd,program,args,input) => execFileSync(program,args,{...options(r,cwd),input}).trim();
const npm = (r,cwd,args,input) => run(r,cwd,'npm',
  ['--offline','--no-update-notifier','--no-audit','--no-fund','--ignore-scripts','--cache',r.cache,...args],input);

function reject(r, cwd, args, pattern) {
  const proc = spawnSync(r.node,args,options(r,cwd));
  assert.ifError(proc.error);
  assert.notEqual(proc.status,0,args.join(' '));
  assert.match(proc.stderr,pattern);
  console.log('refusal', proc.stderr.split('\n').find(s => pattern.test(s)));
}

function layout(work, name, node) {
  const root = join(work,name);
  mkdirSync(root,{recursive:true});
  const source = join(root,'producer'), release = join(root,'release');
  const consumer = join(root,'consumer'), home = join(root,'home'), cache = join(root,'cache');
  for (const dir of [source,consumer,home,cache]) mkdirSync(dir);
  const env = { PATH:dirname(node)+':/usr/bin:/bin', HOME:home, TMPDIR:home, LANG:'C.UTF-8' };
  return {source,release,consumer,cache,env,node};
}

function materialize(r, useScript) {
  const { source, release } = r;
  for (const path of [
    'package.json','package-lock.json','LICENSE',stage,app+'/scripts/embed-library.ts',
    app+'/lib',app+'/examples/counter.lisp',app+'/docs/install.md',
    ...Array.from(expected.values()).flatMap(dir => [dir+'/src',dir+'/package.json']),
  ]) cpSync(path,join(source,path),{recursive:true});
  assert(!existsSync(join(source,'node_modules')));
  const label = useScript
    ? npm(r,source,['run','-s','stage','-w',app,'--',release])
    : run(r,source,r.node,[stage,release]);
  const manifest = read(join(release,'SHA256SUMS'));
  assert.equal(label,sha(manifest)+'  SHA256SUMS');
  run(r,release,'sha256sum',['--quiet','-c','SHA256SUMS']);
  const inventory = [];
  function inspect(dir) {
    for (const item of readdirSync(dir,{withFileTypes:true})) {
      const file = join(dir,item.name);
      if (item.isDirectory()) inspect(file);
      else {
        assert(item.isFile(),file);
        if (file !== join(release,'SHA256SUMS')) inventory.push(relative(release,file));
      }
    }
  }
  inspect(release);
  const names = manifest.trimEnd().split('\n').map(row => row.slice(66));
  assert.deepEqual(names,inventory.sort());
  const lock = obj(join(release,'package-lock.json')).packages;
  const keys = [''];
  for (const [name,dir] of expected) {
    const original = obj(join(source,dir,'package.json'));
    const projected = obj(join(release,dir,'package.json'));
    assert.equal(projected.name,name);
    assert.equal(projected.private,true);
    assert.equal(projected.version,original.version);
    assert.deepEqual(projected.exports,original.exports);
    assert.deepEqual(projected.dependencies,original.dependencies);
    assert(!projected.devDependencies);
    assert.deepEqual(lock['node_modules/'+name],{resolved:dir,link:true});
    keys.push(dir,'node_modules/'+name);
  }
  assert.deepEqual(Object.keys(lock).sort(),keys.sort());
  const library = app+'/src/world/library-sources.ts';
  run(r,release,r.node,[app+'/scripts/embed-library.ts']);
  assert.deepEqual(readFileSync(join(release,library)),readFileSync(join(source,library)));
  run(r,release,'sha256sum',['--quiet','-c','SHA256SUMS']);
  console.log('built',useScript ? 'npm' : 'node',sha(manifest),names.length,'files',
    'lock',sha(read(join(release,'package-lock.json'))),'library',sha(read(join(release,library))));
  return manifest;
}

function install(r) {
  const {release} = r;
  assert.deepEqual(readdirSync(r.cache),[]);
  npm(r,release,['ci']);
  const state = JSON.parse(npm(r,release,['ls','--json','--omit=dev','--all']));
  const links = join(release,'node_modules');
  assert.deepEqual(Object.keys(state.dependencies).sort(),[...expected.keys()].sort());
  for (const [name,dir] of expected) {
    assert.equal(realpathSync(join(links,name)),join(release,dir));
    assert.equal(state.dependencies[name].version,obj(join(dir,'package.json')).version);
  }
  assert.deepEqual(readdirSync(links).filter(s => !s.startsWith('.')),['@go-go-golems']);
  assert.deepEqual(readdirSync(join(links,'@go-go-golems')).sort(),[...expected.keys()].map(n=>n.split('/')[1]).sort());
  run(r,release,'sha256sum',['--quiet','-c','SHA256SUMS']);
}

export function roots(work,node=process.execPath) {
  const a = layout(work,'first',node), b = layout(work,'second root/deeper',node);
  console.log('tools',process.platform,process.arch,
    run(a,a.consumer,node,['-v']),npm(a,a.consumer,['--version']),
    run(a,a.consumer,'cc',['--version']).split('\n')[0],
    run(a,a.consumer,'ld',['--version']).split('\n')[0]);
  console.log('production', JSON.stringify(versions()));
  console.log('inputs', 'root-lock',sha(read('package-lock.json')),'stage',sha(read(stage)),
    'embed',sha(read(app+'/scripts/embed-library.ts')));
  const first = materialize(a,false);
  assert.equal(materialize(b,true),first);
  return [a,b].map(r => finish(r,first));
}

export function single(work) {
  const r = layout(work,'instance',process.execPath);
  return finish(r,materialize(r,false));
}

function finish(r,manifest) {
  // Producer npm script execution may have written log metadata. The
  // consumer gets a separate cache, verified empty just before npm ci.
  r.cache = join(r.consumer,'empty-cache');
  mkdirSync(r.cache);
  install(r);
  symlinkSync(relative(r.consumer,join(r.release,'node_modules')),join(r.consumer,'node_modules'),'dir');
  r.identity = sha(manifest);
  return r;
}

export function consume(r, script, ...args) {
  cpSync(join(here,script),join(r.consumer,script));
  const text = run(r,r.consumer,r.node,['--conditions=ctk-source','--stack-size=4000',script,r.release,...args]);
  console.log(text);
}

export function qualify(r) {
  const {consumer,release,source,node} = r;
  const text = npm(r,release,['run','-s','repl','-w',app],read(app+'/examples/counter.lisp'));
  assert.deepEqual(text.split('\n').slice(-2),['16','5']);
  console.log('REPL',JSON.stringify(text.split('\n')));
  const program = read(join(release,'README.md')).split('```js\n')[1].split('\n```')[0];
  writeFileSync(join(consumer,'example.mjs'),program);
  assert.equal(run(r,consumer,node,['--conditions=ctk-source','example.mjs']),"[ '17', 'NIL' ]");
  consume(r,'81-imports.mjs');
  assert(!existsSync(join(source,'node_modules')));
}

export function controls(r) {
  const {source,consumer,release} = r;
  const bad = join(source,'rejected');
  const lock = join(source,'package-lock.json'), contents = read(lock), missing = JSON.parse(contents);
  delete missing.packages['node_modules/@go-go-golems/rv32'];
  writeFileSync(lock,JSON.stringify(missing));
  reject(r,source,[stage,bad],/expected a locked workspace for @go-go-golems\/rv32/);
  writeFileSync(lock,contents);
  const lib = join(source,app,'lib/trees.lisp'), authored = read(lib);
  writeFileSync(lib,authored+'\n;; changed after embedding\n');
  reject(r,source,[stage,bad],/stale apps\/common-lisp\/src\/world\/library-sources.ts/);
  writeFileSync(lib,authored);
  assert(!existsSync(bad));
  // The link belongs only to this disposable consumer. A fresh offline ci
  // below must put the missing package back before running the same program.
  unlinkSync(join(release,'node_modules/@go-go-golems/compiler-toolkit'));
  reject(r,consumer,['--conditions=ctk-source','example.mjs'],/Cannot find package '@go-go-golems\/compiler-toolkit'/);
  r.cache = join(consumer,'rebuild-cache');
  mkdirSync(r.cache);
  install(r);
  qualify(r);
  console.log('reinstalled after removal');
}
