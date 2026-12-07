import { definePlugin, check, select, runtime } from '../sdk.mjs';
export default definePlugin('realworld',g=>{
  for(const project of ['sqlite','zlib','quickjs','chibicc','xz','zstd'])g.task('realworld-'+project,t=>t
    .on('test',p=>p.onHosts('uu').require(check('realworld/'+project+'/native')))
    .on('checkpoint',p=>p.require(check('realworld/'+project+'/native'),check('test/apps/c')))
    .on('integrate',p=>p.require(check('corpus/torture/native'),check('spec/native-checked'))));
  g.task('corpus-triage',t=>t
    .on('test',p=>p.onHosts('uu').budget('3m')
      .require(check('corpus/torture/native'))
      .mutate(runtime('rerun-failures',(ctx,draft)=>{
        for(const c of ctx.catalog.values())if(c.id.startsWith('realworld/')&&c.engine==='native'&&ctx.history.latest(c.id)?.verdict==='fail')draft.require(check(c.id));
      }))
      .recommend(select().name('realworld/*/native').orderBy('minutes').take(3),{priority:10}))
    .on('integrate',p=>p.require(select().name('realworld/*/native'))));
});
