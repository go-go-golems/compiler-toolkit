// Count the plans the real backend produced. An observer installed on
// Native itself would disable stack planning, so inspect the completed DAG.
import assert from 'node:assert/strict';
import { Native, Session } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { run } from '../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs';
import { profile } from './01-stack.mjs';

class Scope extends Native {
  counts = {units:0, functions:0, top:0, unnamed:0, named:0, specialized:0,
    capturedOrVariable:0, remaining:0, plans:0, decisions:0};

  compile(graph, world, linkage) {
    const target = super.compile(graph, world, linkage);
    const runs = graph.runs('verified');
    const {stacks,sites} = graph.get('verified');
    assert.equal(graph.runs('verified'),runs);
    const c = this.counts;
    ++c.units;
    c.plans += stacks.size;
    for (const fn of sites.functions) {
      ++c.functions;
      const code = sites.program.functions[fn.id];
      if (!fn.id) { ++c.top; continue; }
      if (code.name === undefined) { ++c.unnamed; continue; }
      ++c.named;
      // Descriptive partition only. Do not reimplement call planning.
      if (fn.kernel || fn.loop) ++c.specialized;
      else if (code.captures.length || code.optional.length || code.rest !== undefined || code.keys)
        ++c.capturedOrVariable;
      else ++c.remaining;
    }
    return target;
  }
}

function deployment() {
  const {sample} = profile();
  const scope = new Scope(nativeWindow).stack(65536 / BigInt64Array.BYTES_PER_ELEMENT);
  scope.specialize(site => {
    if (site.kind === 'stack') ++scope.counts.decisions;
    return true;
  });
  return {backend:scope,sample};
}

function check() {
  const s = new Session();
  const {backend} = deployment();
  try {
    s.use(backend).evaluate('(defun descend (n) (if (< n 1) n (descend (1- n))))');
    s.use();
    assert.deepEqual(s.evaluate('(descend 1)'),[0n]);
    assert(backend.counts.plans && s.describe().native.stackCalls);
    assert.equal(backend.counts.plans,backend.counts.decisions);
    console.log('POSITIVE ' + JSON.stringify(backend.counts));
  } finally { s.close(); }
}

check();
if (process.argv[2] !== 'probe') {
  const {backend,sample} = deployment();
  let names = 0, runs = 0, calls = 0;
  run(['native', ...process.argv.slice(2)], {backend, sample(before,after) {
    const row = sample(before,after);
    ++names;
    runs += row[1];
    calls += row[2];
    return row;
  }});
  const c = backend.counts;
  assert.equal(c.decisions,c.plans);
  assert.equal(c.functions,c.top+c.unnamed+c.named);
  assert.equal(c.named,c.specialized+c.capturedOrVariable+c.remaining);
  console.log('SCOPE ' + JSON.stringify({names,runs,calls,...c}));
}
