import { definePlugin, check, runtime } from '../sdk.mjs';
export default definePlugin('wasm',g=>{
  for(const file of ['structurize','vectorize','legalize','regalloc-edges','decode','encode','checks'])g.check('wasm/'+file,c=>c
    .tags('wasm','unit').workspaces('apps/wasm')
    .nodeTest(n=>n.cwd('apps/wasm').files('test/'+file+'.test.ts').checksMode('both'))
    .resources({jobs:1,minutes:0.3,timeout:10}));
  g.task('structurizer',t=>t
    .on('test',p=>p.step('cfg',s=>s.run(check('wasm/structurize'))
      .onResult(runtime('diagnose-cfg',(_ctx,result,dag)=>{
        if(result.verdict!=='pass')dag.step('encoding-diagnostic',s=>s.run(check('wasm/encode'),check('wasm/decode')).diagnostic());
      }))))
    .on('checkpoint',p=>p.local().require(check('wasm/structurize'),check('wasm/encode'),check('wasm/decode')))
    .on('integrate',p=>p.require(check('spec/rt-native'),check('realworld-rt/sqlite/native'))));
  // The vectorizer test file itself compares interpreter and native.
  // Explicitly choosing it is intentional; no interpreter corpus is selected.
  g.task('vectorizer',t=>t
    .on('test',p=>p.require(check('wasm/vectorize')))
    .on('checkpoint',p=>p.local().require(check('wasm/vectorize'),check('wasm/legalize'),check('wasm/regalloc-edges')))
    .on('integrate',p=>p.require(check('spec/native'),check('spec/native-checked'))));
});
