// Each variant changes only transfer planning. Code generation, deployment,
// input order and the set of service effects are held constant.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Native, Session } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { header } from '../../../../../../apps/common-lisp/src/world/native-abi.ts';

const [commit, label] = process.argv.slice(2);
const timing = !!label;
const source = readFileSync(new URL('../../CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp', import.meta.url), 'utf8');
const digest = createHash('sha256').update(source).digest('hex');
const compiler = new Session();
const artifact = compiler.compile(source, '40-program.lisp');
compiler.close();

const variants = ['vm', 'all', 'skip', 'project', 'both'];
const names = ['numeric','counter','visitor','parser','wide','escaped','bytes','defaults'];
// Independent SBCL and VM checksums in CL-016's 41-measure run. The short
// run covers a trip for each parity. The long run spans all unsigned bytes.
const n = timing ? 256 : 2;
const answers = timing ? [11184896,98944,36736,12416,32640,16384,32640,114816] : [6,11,33,97,1,1,509,8];
const now = timing ? () => process.hrtime.bigint() : () => 0n;
const cpu = timing ? () => {
  const { user, system } = process.cpuUsage();
  return user + system;
} : () => 0;
const empty = { args: [], locals: [], functions: [], packets: [] };

function plan(g, variant) {
  const sites = g.get('sites');
  const entries = g.get('transfers');
  if (variant === 'both') return entries;
  // The alternative stage composes with the checked sites. No second emitter.
  const maps = entries.map((perFunction, id) => {
    const { layout } = sites.functions[id];
    const map = new Map();
    for (const [pc, entry] of perFunction) {
      const { point } = entry;
      if (variant === 'skip' && entry.immediate) map.set(pc, entry);
      else if (variant === 'project') map.set(pc, { point, inputs: entry.inputs ?? empty });
      else map.set(pc, { point, inputs: {
        args: [...layout.args], locals: point.active.map(id => [id, layout.locals.get(id)]),
        functions: [...layout.functions],
        packets: layout.packets.slice(0,point.depth).map(({ offset }, d) => [d, offset + 1]),
      } });
    }
    return map;
  });
  g.set('transfers', maps);
  return maps;
}

// Check that the target does not depend on stale scratch cells. Poison only
// the words that do not belong to the input set. The raw markers stay valid.
function checkingLink(p, words, g, counts) {
  const target = nativeWindow(p, words);
  const functions = g.get('sites').functions;
  const plans = g.get('transfers');
  return { ...target, invoke(id, data) {
    const pc = Number(data[header.pc]);
    const { inputs } = plans[id].get(pc);
    assert(inputs);
    const { layout } = functions[id];
    const keep = new Set();
    for (const pairs of Object.values(inputs)) for (const [,offset] of pairs) keep.add(offset);
    const poison = offset => {
      if (keep.has(offset)) return;
      data[offset] = -1n;
      counts.poisoned++;
    };
    for (const map of [layout.args, layout.functions]) {
      for (const offset of map.values()) if (!keep.has(offset)) {
        poison(offset);
        data[offset + 1] = -1n;
      }
    }
    for (const offset of layout.locals.values()) poison(offset);
    for (const { offset } of layout.packets) poison(offset + 1);
    target.invoke(id, data);
    counts.calls++;
  } };
}

function backend(variant, counts) {
  let current;
  class Trial extends Native {
    extend(graph, world) {
      current = super.extend(graph, world);
      plan(current, variant);
      return current;
    }
  }
  const target = new Trial(timing ? nativeWindow : (p, words) => checkingLink(p, words, current, counts));
  if (!timing) target.observe(e => {
    if (counts.trace) counts.trace.push([e.file, e.id, e.entry, e.pc, e.op, e.steps, e.fast, e.misses, e.kernel]);
  });
  return target;
}

const clients = new Map();
function install(variant) {
  const session = new Session();
  const counts = { poisoned: 0, calls: 0 };
  const mode = variant === 'vm' ? undefined : backend(variant, counts);
  clients.set(variant, { session, mode, counts });
  session.use(mode).load(artifact);
  session.use();
}

const times = new Map(), traces = new Map();
function run(variant, name, repeats, round, position) {
  const { session, counts } = clients.get(variant);
  const { world, machine } = session;
  const fn = world.intern(name.toUpperCase()+'-BATCH');
  const args = [world.heap.integer(BigInt(n))];
  world.heap.collect();
  const before = session.describe();
  if (!timing) counts.trace = [];
  let total = 0;
  const c = cpu(), start = now();
  for (let i = 0; i < repeats; i++) {
    const [v] = machine.call(fn, args);
    total += Number(world.heap.integerValue(v));
  }
  const us = Number(now() - start)/1000;
  const cpu_us = cpu() - c;
  const after = session.describe();
  assert.equal(total, answers[names.indexOf(name)] * repeats, variant + ' ' + name);
  const count = {};
  for (const key of ['regions','invocations','entries','steps','fast','misses','kernelHits','kernelMisses','wordsIn','wordsOut'])
    count[key] = (after.native[key] - before.native[key])/repeats;
  if (variant !== 'vm') {
    assert.equal(after.instructions, before.instructions);
    assert(count.invocations > 0);
    const skip = variant === 'both' || variant === 'skip';
    assert.equal(count.invocations < count.regions, skip);
    if (!timing) {
      if (!traces.has(name)) traces.set(name, counts.trace);
      else assert.deepEqual(counts.trace, traces.get(name), variant + ' ' + name);
    }
  }
  if (round >= 0) console.log(JSON.stringify({ commit, label, digest, variant, name, n, round, position, repeats,
    checksum: total/repeats, ...count, us: us/repeats, cpu_us: cpu_us/repeats,
    gc: (after.heap.collections-before.heap.collections)/repeats }));
  return us;
}

try {
  for (const v of variants) install(v);
  if (timing) for (const name of names) {
    // Calibrate with the fastest warm sample. Target at most 1% of the
    // sample from a 1 ms scheduling interval, as in CL-016.
    const best = Math.min(...variants.map(v => run(v, name, 1, -1, -1)));
    times.set(name, Math.max(1,Math.ceil(100*1000/best)));
  }
  // Each variant occupies every position once. Alternate workload direction.
  for (let r = 0; r < (timing ? variants.length : 1); r++) {
    for (const name of r%2 ? [...names].reverse() : names) {
      for (let i = 0; i < variants.length; i++)
        run(variants[(i+r)%variants.length], name, times.get(name) ?? 1, r, i);
    }
  }
  if (!timing) for (const [variant, { session, counts }] of clients) {
    assert.equal(counts.calls, session.describe().native.invocations);
    if (variant === 'both') assert(counts.poisoned > 0);
    session.world.heap.verify();
    console.log('checked', variant, counts.calls, counts.poisoned);
  }
} finally {
  for (const { session } of clients.values()) {
    session.close();
    const stats = session.describe().native;
    assert.equal(stats.linked, stats.released);
    assert.equal(stats.liveBytes, 0);
  }
}
