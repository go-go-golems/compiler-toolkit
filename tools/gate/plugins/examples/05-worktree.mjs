import { definePlugin, check, select, runtime } from '../sdk.mjs';
export default definePlugin('worktree',g=>{
  g.check('worktree/test-file',c=>c.parameter('file',p=>p.string()).nodeTest(n=>n.files({op:'param',name:'file'}).checksMode('both')));
  g.task('changed-tests',t=>t
    .on('test',p=>p.mutate(runtime('changed-tests',async(ctx,draft)=>{
      const files=await ctx.git.changedFiles({since:'merge-base'});
      const tests=files.filter(f=>f.exists&&f.path.endsWith('.test.ts'));
      for(const f of tests)draft.require(check('worktree/test-file',{file:f.path}));
      const owners=new Set(files.map(f=>ctx.workspace.ownerOf(f.path)).filter(Boolean));
      for(const owner of owners)if(ctx.catalog.has('typecheck/'+owner))draft.require(check('typecheck/'+owner));
      if(!tests.length&&!owners.size)draft.require(check('typecheck/tools/gate'));
    })))
    .on('checkpoint',p=>p.require(select().affected()))
    .on('integrate',p=>p.require(select().affected())));
});
