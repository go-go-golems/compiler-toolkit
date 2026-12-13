// Run only through 01-timing.sh on uu. One cold process per mode per input.
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileSource, translate, recordProfile, compileWhole, runWhole } from '@go-go-golems/ctk-js';
import { createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { programSource } from '../../../../../../tools/bench-js/programs.ts';

const [fixture, mode, commit, dir] = process.argv.slice(2);
const inputs = {
  'react-ssr': { N: 1, R: 20, SEED: 12345 },
  'acorn-parse': { N: 1, INPUT: 'acorn/dist/acorn.js' },
  'acorn-train': { N: 1, INPUT: 'react/cjs/react.production.js' },
};
const source = fixture === 'twice'
  ? 'function twice(x) { return x+x } let n=0; for(let i=0;i<100;i++) n+=twice(i); console.log(n)'
  : programSource(fixture === 'acorn-train' ? 'acorn-parse' : fixture, inputs[fixture], dir);
const sha = s => createHash('sha256').update(s).digest('hex');
let expected = '';
// The trusted benchmark drivers and their pinned inputs are the entire domain.
Function('console', source)({log: (...args) => { expected += args.join(' ') + '\n'; }});
const ms = {};
function stage(name, run) {
  return (...args) => {
    const start = performance.now();
    const result = run(...args);
    ms[name] = Math.round(performance.now() - start);
    console.error(fixture, mode, name, ms[name], 'ms', process.resourceUsage().maxRSS, 'KiB peak');
    return result;
  };
}
function session() {
  return tk.graph('profiled JS')
    .node('source', () => source)
    .node('policy', () => false)
    .node('program', ['source'], stage('program', s => compileSource(s).program))
    .node('ign', ['program'], stage('ign', p => {
      const {module, skipped} = translate(p);
      assert.equal(skipped.length, 0, skipped[0]?.error.message);
      return module;
    }))
    .node('profile', ['ign'], stage('profile', m => {
      let printed = '';
      const global = Object.create(globalThis, {console: {value: {log: (...args) => { printed += args.join(' ') + '\n'; }}}});
      const profile = recordProfile(m, {global, write: s => { printed += s; }});
      assert.equal(printed, expected);
      return profile;
    }))
    .node('whole', ['ign','profile','policy'], stage('whole', (m, profile, tierUpOnEntry) =>
      compileWhole(m, {profile, tierUpOnEntry})))
    .node('wasm', ['whole'], stage('wasm', p => runWhole(p, 'wasm')))
    .node('native', ['whole'], stage('native', p => runWhole(p, 'native')));
}
const results = [];
// The small input exercises both consumers in both orders. Real programs measure the policy edit.
for (const target of fixture === 'twice' ? ['wasm','native'] : ['wasm']) {
  let g;
  const requests = [[false, target], [true, target]];
  if (fixture === 'twice') requests.push([true, target === 'wasm' ? 'native' : 'wasm']);
  for (const [policy, engine] of requests) {
    if (!g || mode === 'fresh') g = session();
    for (const key of Object.keys(ms)) delete ms[key];
    if (g.get('policy') !== policy) g.set('policy', policy);
    const {code, stdout, stderr} = g.get(engine);
    assert.equal(code, 0, stderr);
    assert.equal(stdout, expected);
    const p = g.get('whole');
    results.push({policy, engine, ms:{...ms}, runs:g.names.map(k => g.runs(k)),
      functions:[g.get('ign').fns.length, p.tjs.fns.length, p.ir.fns.length], checksum:sha(stdout)});
  }
}
console.log(JSON.stringify({fixture, mode, commit, source:sha(source), expected, results, maxRSSKiB:process.resourceUsage().maxRSS}));
