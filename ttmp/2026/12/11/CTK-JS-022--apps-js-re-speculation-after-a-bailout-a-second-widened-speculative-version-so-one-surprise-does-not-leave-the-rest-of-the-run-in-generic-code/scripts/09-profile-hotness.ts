// 09-profile-hotness.ts — CTK-JS-022 diary step 3: corpus/respeculate.js's functions' invocations/back edges in its own
// profile and in adversarialProfile(own, ['smi']) (which raises every function's invocations to 1,000, hiding long
// loops). Run from apps/js: cp …/scripts/09-profile-hotness.ts test/zz-tmp.ts && node --conditions=ctk-source test/zz-tmp.ts
import { adversarialProfile, importProgram, matchProfile, recordProfile, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';
const f = fixture('respeculate.js');
const { module } = translate(importProgram(f.listing, f.source));
const own = recordProfile(module, { write: () => {}, label: 'r' });
for (const p of [own, adversarialProfile(own, ['smi'])]) console.log([...matchProfile(module, p).of].map(([n, fp]) => `${n} ${fp.invocations}/${fp.backedges}`).join('; '));
