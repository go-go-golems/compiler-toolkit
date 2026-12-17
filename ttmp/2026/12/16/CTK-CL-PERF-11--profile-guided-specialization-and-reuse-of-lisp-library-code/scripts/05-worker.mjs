// One independent service process. Only training and the untimed proof
// probe observe execution. Deployments decide at installation or first entry.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { native, onEntry, onInstall, restore } from '@go-go-golems/ctk-common-lisp';
import { feedback } from '@go-go-golems/ctk-common-lisp/node-feedback';
import { nativeWindow, windowStore } from '@go-go-golems/ctk-run/window';
import { serve } from '../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs';

const [mode, trial, action] = process.argv.slice(2);
const timed = trial === 'measure';
const info = { accepted: [] };
let image, request, store, enabled = false;
const clocks = timed || trial === 'setup';
const now = () => clocks ? process.hrtime.bigint() : 0n;
function open(bytes, configure) {
  const start = now();
  if (action !== 'raw') {
    const fresh = action === 'train' || action === 'digest';
    image = feedback(bytes, fresh ? undefined : readFileSync('app.feedback'));
    info.profile = image.describe();
    if (action === 'deploy') {
      request = JSON.parse(readFileSync('request.json', 'utf8'));
      assert.equal(request.image, info.profile.image);
    }
  }
  const prepared = now();
  const session = image ? image.restore(configure) : restore(bytes, configure);
  if (clocks) {
    info.prepare_ns = Number(prepared - start);
    info.restore_ns = Number(now() - prepared);
  }
  return session;
}

function configure(session, engine, selected) {
  if (action === 'raw' || action === 'digest' || action === 'read') return;
  if (action === 'train') {
    assert(!timed);
    session.use(onEntry(native(nativeWindow)).when(entry => {
      if (enabled) image.record(entry);
      return false;
    }));
    // Each STATS pair brackets one block. PING returns cached text and
    // performs no Lisp work. The launch and warmup calls remain excluded.
    return () => { enabled = !enabled; };
  }
  const observed = image.programs();
  if (action === 'proof') {
    assert(!timed);
    info.proofs = [];
    session.use(onEntry(entry => ({
      compile(graph, world, linkage) {
        const { sites } = native(nativeWindow).extend(graph, world, linkage).get('verified');
        info.proofs.push({
          key: entry.program,
          functions: sites.functions.map(f => ({ id: f.id, sites: [...f.calls] })),
        });
        // Use the ordinary bytecode engine after probing this program once.
        return undefined;
      },
    })).when(e => e.program !== undefined && observed.has(e.program)));
    return;
  }

  assert.equal(action, 'deploy');
  const members = new Set(request.members);
  const admitted = observed.filter(p => members.has(p.key));
  assert.equal(admitted.describe().length, members.size);
  if (request.store) {
    const { directory, build, capacity } = request.store;
    store = windowStore(directory, build, capacity);
  }
  const link = store ? store.link : nativeWindow;
  const standard = native(link);
  const targets = new Map();
  if (request.omit !== undefined) {
    standard.specialize(site => site.kind !== 'call' || site.operator !== request.omit);
  }
  if (request.operators) {
    for (const program of admitted) {
      const functions = program.functions();
      const ops = new Map(request.operators[program.key].map(([id, names]) => [id, new Set(names)]));
      targets.set(program.key, native(link).specialize(site => site.kind !== 'call' ||
        (functions.has(String(site.id)) && ops.get(site.id)?.has(site.operator) === true)));
    }
  }
  const choose = unit => {
    info.accepted.push(unit.program);
    return targets.get(unit.program) ?? standard;
  };
  const plan = request.lazy ? onEntry(choose) : onInstall(choose);
  plan.when(unit => unit.program !== undefined && admitted.has(unit.program));
  if (request.group) plan.groupBy(unit => { selected.push(unit.file); return unit.file; });
  info.plan = plan.describe();
  session.use(plan);
}

await serve(mode, trial, configure, open);
if (action === 'train') {
  assert(!enabled);
  writeFileSync('app.feedback', image.save());
  info.profile = image.describe();
  info.observed = image.programs().describe();
}
if (store) {
  const { directory, ...accounting } = store.describe();
  info.store = accounting;
}
writeFileSync('worker.json', JSON.stringify(info));
