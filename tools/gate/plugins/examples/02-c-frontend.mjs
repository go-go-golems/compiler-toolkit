import { definePlugin, fragment, check, changed } from '../sdk.mjs';
const cTests = fragment.check('c-tests',(c,{file,names})=>c
  .workspaces('apps/c').tags('c','unit')
  .nodeTest(n=>n.cwd('apps/c').files(file).names(names).checksMode('both'))
  .resources({jobs:1,minutes:0.2,timeout:10}));
export default definePlugin('c-frontend',g=>{
  g.check('c/macros',c=>c.use(cTests,{file:'test/pp.test.ts',names:/rescanning|__VA_ARGS__|# and ##/}));
  g.check('c/preprocessor',c=>c.use(cTests,{file:'test/pp.test.ts'}));
  g.check('c/gnu',c=>c.use(cTests,{file:'test/gnu-c.test.ts'}));
  g.check('c/link',c=>c.use(cTests,{file:'test/link.test.ts'}));
  g.task('preprocessor',t=>t.scope('apps/c/**')
    .on('test',p=>p.require(check('c/macros')).when(changed('apps/c/test/pp.test.ts'),q=>q.require(check('c/preprocessor'))))
    .on('checkpoint',p=>p.local().require(check('c/preprocessor'),check('c/gnu'),check('typecheck/apps/c')))
    .on('integrate',p=>p.require(check('test/apps/c'),check('corpus/c-testsuite/native'))));
  g.task('c-linker',t=>t.on('test',p=>p.require(check('c/link')))
    .on('checkpoint',p=>p.local().require(check('test/apps/c')))
    .on('integrate',p=>p.require(check('realworld/sqlite/native'),check('realworld/chibicc/native'))));
});
