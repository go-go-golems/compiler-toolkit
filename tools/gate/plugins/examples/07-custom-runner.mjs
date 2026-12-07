// Custom runner using actual C program fixture expectations, without shell
// scripts. Explicit opt-in to the mid interpreter as a reference check.
import { definePlugin, check, param, runtime } from '../sdk.mjs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export default definePlugin('c-reference-program',g=>{
  g.runner('c-reference-case',r=>r
    .parameter('case',p=>p.string())
    .execute(runtime('run-reference-case',async(ctx,args)=>{
      if(!/^[a-z0-9-]+$/.test(args.case))throw Error('invalid fixture name');
      const load=p=>import(pathToFileURL(join(ctx.repo,p)).href);
      const [{compile},{fileResolver},{run}]=await Promise.all([
        load('apps/c/src/index.ts'),load('apps/c/src/front/resolve.ts'),load('apps/c/src/run/test-host.ts'),
      ]);
      const rel='apps/c/test/programs/'+args.case;
      const file=join(ctx.repo,rel+'.c');
      const expected=ctx.fs.readText(rel+'.expected');
      const r=compile(ctx.fs.readText(rel+'.c'),file,{resolve:fileResolver([]),check:true});
      const res=run(r.program);
      const actual=res.out+(res.out.endsWith('\n')||!res.out?'':'\n')+'[exit '+res.code+']\n';
      ctx.observe.test({id:args.case,key:'reference',status:actual===expected?'pass':'fail',detail:{expected,actual}});
      ctx.artifacts.json('comparison.json',{expected,actual});
    })));
  g.check('c/reference-case',c=>c
    .parameter('case',p=>p.string())
    .tags('c','reference').workspaces('apps/c').engine('interp').optIn()
    .runner('c-reference-case',{case:param('case')})
    .expect(e=>e.record('reference',1)));
  g.task('c-pointer-reference',t=>t
    .on('test',p=>p.require(check('c/reference-case',{case:'pointers'})))
    .on('checkpoint',p=>p.require(...['pointers','neg-index','structs','order'].map(name=>check('c/reference-case',{case:name}))))
    .on('integrate',p=>p.require(check('corpus/torture/native'))));
});
