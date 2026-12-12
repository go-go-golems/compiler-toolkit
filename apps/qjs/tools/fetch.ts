// fetch.ts — the gate's `qjs-quickjs` fetch: the pinned QuickJS release downloaded, checked against its sha256 and
// extracted with apps/qjs's patch into $CTK_THIRD_PARTY (apps/c's fetchProject on quickjs/manifest.json); prints the
// source tree. The same as `npm run qjs -- fetch`.
import { fetchQuickJS } from '../src/index.ts';

console.log(fetchQuickJS({ log: s => console.error(s) }));
