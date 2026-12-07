import { definePlugin, fragment, check, select } from '../sdk.mjs';
const native = fragment.check('native-backend').method('onArchitecture',(c,arch)=>c.architectures(arch).onHosts(arch==='x64'?'uu':'bling'));
export default definePlugin('backend',g=>{
  g.check('backend/a64-immediates',c=>c.use(native).onArchitecture('arm64').nodeTest(n=>n.cwd('packages/backend').files('test/a64-imm.test.ts')));
  g.task('a64-codegen',t=>t
    .on('test',p=>p.require(check('backend/a64-immediates')))
    .on('checkpoint',p=>p.onHosts('bling').require(check('test/apps/wasm'),check('spec/native')))
    .on('integrate',p=>p.require(check('spec/native'),check('spec/native-checked'))));
  g.task('repository',t=>t.on('pr',p=>p.require(select().where({op:'runtime',id:'full-suites',options:{},fn:(_ctx,c)=>!!c.legacy&&c.legacy.tiers.includes('full')}))));
});
