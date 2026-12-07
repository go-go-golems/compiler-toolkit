import { definePlugin, fragment, check, param, changed } from '../sdk.mjs';

const focused = fragment.check('focused-mid', (c, { names }) => c
  .tags('optimizer', 'unit').workspaces('packages/mid')
  .nodeTest(n => n.cwd('packages/mid').files('test/opt.test.ts').names(names).checksMode('both'))
  .expect(e => e.minPassed(1)));

export default definePlugin('optimizer', g => {
  for (const [id,names] of Object.entries({
    gvn:'^gvn:', licm:'^licm:', simplify:'^simplify:', inline:'^inline:',
    memory:'gvn:|licm:|dead slots:|whole program:',
    random:'optimizer on random functions',
  })) g.check('mid/'+id,c=>c.use(focused,{names}));
  g.check('mid/focused',c=>c.parameter('names',p=>p.string().default('.*')).use(focused,{names:param('names')}));
  g.area('memory-facts',a=>a.files('packages/mid/src/facts.ts').affects('memory-semantics'));
  g.area('memory-semantics',a=>a.verify('test',check('mid/memory')).verify('checkpoint',check('mid/random')));
  for(const id of ['gvn','licm','simplify','inline']) g.task(id,t=>t
    .scope('packages/mid/**')
    .inferImpact(i=>i.fromChangedFiles().followAreaDependencies().includeAreaVerification())
    .on('test',p=>p.require(check('mid/'+id)).when(changed('packages/mid/src/facts.ts'),q=>q.require(check('mid/memory'))))
    .on('checkpoint',p=>p.local().require(check('test/packages/mid')))
    .on('integrate',p=>p.require(check('test/apps/wasm'),check('spec/native-checked'),check('corpus/torture/native'))));
});
