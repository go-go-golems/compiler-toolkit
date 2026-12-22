// measure/progress.js: the table at the end of the chapters. All engines in turns → data/progress.json
const { best, sample, save } = require('./quick.js'), S = require('book:lib/stages'), T = require('book:lib/tuner'), P = require('book:lib/pictures'), x = P.picture(3, 0, 0).data;
const tune = (k, o) => T.tune(k, { ...o, time: sample, rounds: 6, near: 2 }), rows = S.STAGES.map((s) => { const e = s.make({ tune }); return { chapter: s.chapter, name: s.name, kernels: e.kernels, between: e.between, memory: e.memory, right: S.right(e.run), run: e.run, us: Infinity }; });
for (let i = 0; i < 4; i++) for (const r of rows) r.us = Math.min(r.us, best(() => r.run(x), 50) * 1000); for (const r of rows) delete r.run;
save('progress', { rows }); console.log(S.table(rows)); console.log(rows.map((r) => r.between && Math.round(r.between / 1024)).join(' '));
