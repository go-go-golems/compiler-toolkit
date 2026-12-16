// A minimal clean-root exercise before relying on the installer's npm recipe.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const base = process.argv[2];
const stage = join(base, 'stage with space'), user = join(base, 'outside');
const home = join(base, 'home'), cache = join(base, 'no-cache');
for (const dir of [stage,user,home,cache]) mkdirSync(dir);
const env = { HOME:home, PATH:dirname(process.execPath)+':/usr/bin:/bin', LANG:'C.UTF-8' };
const opts = cwd => ({cwd,env,encoding:'utf8'});
const save = (name,data) => writeFileSync(join(stage,name), JSON.stringify(data,null,2)+'\n');
const local = (dir,pkg) => {
  mkdirSync(join(stage,dir),{recursive:true});
  save(dir+'/package.json',pkg);
  return {
    [dir]: {name:pkg.name,version:pkg.version,dependencies:pkg.dependencies},
    ['node_modules/'+pkg.name]: {resolved:dir,link:true},
  };
};
const version = '0.3.0';
const root = {name:'private-example',private:true,workspaces:['apps/test','packages/library']};
const library = {name:'@stage-probe/lib',version,type:'module',private:true,
  exports:{'.':{'ctk-source':'./entry.ts',default:'./dist.js'}}};
const app = {name:'@stage-probe/app',version,type:'module',private:true,
  exports:{'.':'./main.ts'},dependencies:{[library.name]:'^'+version}};
save('package.json',root);
save('package-lock.json',{name:root.name,lockfileVersion:3,requires:true,
  packages:{'':{name:root.name,workspaces:root.workspaces},...local('apps/test',app),...local('packages/library',library)}});
writeFileSync(join(stage,'packages/library/entry.ts'),'export const value: number = 17;\n');
writeFileSync(join(stage,'apps/test/main.ts'),"export {value} from '@stage-probe/lib';\n");
writeFileSync(join(user,'run.mjs'),"import {value} from '@stage-probe/app'; console.log(value, import.meta.resolve('@stage-probe/app'));\n");
const npm = (...args) => execFileSync('npm',[...args,'--offline','--no-update-notifier','--no-audit','--no-fund','--ignore-scripts','--cache',cache],opts(stage));
console.log('Node',process.version,process.platform,process.arch,'Node-API',process.versions.napi,
  'cc',execFileSync('cc',['--version'],opts(stage)).split('\n')[0]);
assert.deepEqual(readdirSync(cache),[]);
console.log('npm',npm('--version').trim());
const before = readFileSync(join(stage,'package-lock.json'));
console.log(npm('ci').trim());
assert.deepEqual(readFileSync(join(stage,'package-lock.json')),before);
console.log('installed',Object.keys(JSON.parse(npm('ls','--all','--omit=dev','--json')).dependencies));
for (const [pkg,path] of [[app,'apps/test'],[library,'packages/library']])
  assert.equal(realpathSync(join(stage,'node_modules',pkg.name)),join(stage,path));
symlinkSync('../stage with space/node_modules',join(user,'node_modules'),'dir');
const args = ['--conditions=ctk-source','run.mjs'];
const result = execFileSync(process.execPath,args,opts(user)).trim();
console.log(result);
assert.match(result,/^17 file:.*stage%20with%20space\/apps\/test\/main.ts$/);
renameSync(join(user,'node_modules'),join(user,'links'));
const plain = join(user,'node_modules',app.name);
mkdirSync(plain,{recursive:true});
writeFileSync(join(plain,'package.json'),JSON.stringify(app));
writeFileSync(join(plain,'main.ts'),'export const value: number = 17;\n');
const direct = spawnSync(process.execPath,args,opts(user));
console.log('literal node_modules',direct.status,direct.stderr.split('\n').find(s=>s.includes('ERR_')) ?? direct.stdout);
assert.match(direct.stderr,/ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING/);
