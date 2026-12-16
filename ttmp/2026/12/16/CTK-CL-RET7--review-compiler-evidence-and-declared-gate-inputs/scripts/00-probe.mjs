import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {treeInfo, treeIndex} from '../../../../../../tools/gate/cache.ts';
import {fingerprinter} from '../../../../../../tools/gate/src/inputs.ts';
import {reads, resolve} from '../../../../../../tools/gate/inputs.ts';
import {affected, reachOf} from '../../../../../../tools/gate/select.ts';
const root = mkdtempSync(join(tmpdir(),'ctk-evidence-'));
const git = (...args)=>execFileSync('git',['-C',root,'-c','user.email=gate@test','-c','user.name=gate',...args]);
try {
  git('init','-q');
  const inert = ['ttmp/'];
  const config = {root,inert,hosts:{},pins:{},localHash:'same-worktree-configuration'};
  const suite = {name:'cl/declared',workspaces:[],inputs:{paths:['ttmp/A/scripts/**','!ttmp/A/scripts/rejected.*','ttmp/A/data.json'],tools:[]}};
  const families = [suite,{name:'cl/other',workspaces:[],inputs:{paths:['ttmp/B/control.mjs'],tools:[]}},
    {name:'cl/standalone',workspaces:[],inputs:{paths:[],tools:[],unenforced:'control'}}]
    .map(s=>({inputs:resolve(s,[],{inert})}));
  const cat = {config,families,tool:'tools/gate'};
  const snapshot = () => {
    const hash = treeInfo(root).hash;
    const key = fingerprinter(cat,hash,{toolchains:{x64:{}},env:{}});
    return {hash, keys: families.map(f=>key(f)), paths:treeIndex(root,hash).size};
  };
  const file = 'ttmp/A/scripts/check.mjs';
  const paths = [file,'ttmp/A/data.json','ttmp/A/scripts/rejected.ts','ttmp/A/notes.md','ttmp/B/control.mjs','README.md'];
  for (const p of paths) {
    mkdirSync(join(root,p,'..'),{recursive:true});
    writeFileSync(join(root,p),'1\n');
  }
  git('add','-A'); git('commit','-qm','base');
  const start = snapshot();
  console.log('baseline',start);
  const bits = xs => xs.map(x=>Number(x)).join('');
  let disagree = 0;
  for (const p of paths) {
    writeFileSync(join(root,p),'2\n');
    const next = snapshot();
    assert.notEqual(start.hash,next.hash);
    const a = affected([], [p],new Map(),inert);
    const includes = bits(families.map(f=>reads(f.inputs,p)));
    const reaches = bits(families.map(f=>reachOf(a,f.inputs).reached));
    const changes = bits(next.keys.map((k,i)=>k!==start.keys[i]));
    if (reaches!==includes || changes!==includes) disagree++;
    console.log('CHANGE',p,includes,reaches,changes);
    writeFileSync(join(root,p),'1\n');
  }
  assert.equal(snapshot().hash,start.hash);
  console.log('mismatched rows',disagree);
  if (process.argv.includes('--check')) assert.equal(disagree,0);
} finally {rmSync(root,{recursive:true,force:true});}
