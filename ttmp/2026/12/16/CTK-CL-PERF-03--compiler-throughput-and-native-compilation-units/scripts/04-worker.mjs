// CTK-CL-PERF-03. Run only via the companion Gate worker or timing request.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Session, native, restore, onEntry, onInstall, CompiledFile } from '@go-go-golems/ctk-common-lisp';

const [file, image, mode, choice] = process.argv.slice(2);
const timed = mode !== 'check';
const record = { version: process.version, arch: process.arch, mode, choice, phases: {}, results: {}, samples: {} };

function phase(name, action) {
  if (!timed) return action();
  const before = process.cpuUsage();
  const start = performance.now();
  const times = mode === 'profile' && tk.instruments.time().groupBy(e => e.kind + '/' + (e.slot ?? e.name));
  const result = times ? tk.instrument(times, action) : action();
  const ms = performance.now() - start;
  const { user, system } = process.cpuUsage(before);
  const stages = times ? [...times.passes.values()] : undefined;
  record.phases[name] = { ms, cpuMs: (user + system) / 1000, stages };
  return result;
}

// In r10529 these five loop transforms reported zero changes across 17 visits
// each. Leave ordinary simplifies, GVN and mandatory verification untouched.
const edits = ['licm', 'idiom', 'promote', 'unswitch', 'sr'].map(x => 'function/' + x);
const lean = mid.standard.derive('omit optional loop transforms');
for (const id of edits) lean.steps().get(id).disable();

function replay(program, words) {
  // The input comes from mid.baseline. Run once with the stock schedule, then
  // re-run the edited suffix on the same owner. Link the actual edited result.
  const owner = mid.replay(program.ir);
  const a = owner.run(mid.standard), b = owner.run(lean);
  assert.equal(a.reused, 0);
  assert.equal(b.reused, 1);
  assert.equal(a.steps[0].evidence, b.steps[0].evidence);
  for (const m of [a.module, b.module]) m.apply(tk.std.verifySSA).apply(verifyMid);
  const summarize = step => edits.map(id => {
    const events = step.evidence.filter(e => e.slot === id);
    return [id, events.length, events.filter(e => e.status === 'executed').length, events.filter(e => e.changed).length];
  });
  record.replay = { functions: program.ir.fns.length, normal: summarize(a.steps[1]), lean: summarize(b.steps[1]) };
  assert(record.replay.normal.every(([, n, runs]) => n > 0 && runs === n));
  assert(record.replay.lean.every(([, n, runs]) => n > 0 && runs === 0));
  return nativeWindow({ ...program, ir: b.module }, words);
}

const source = 'application.lisp';
const application = span => span.file === source;
function install(s) {
  if (choice === 'vm') return;
  const target = choice === 'replay' ? native(replay).plan(mid.baseline)
    : native(nativeWindow).plan(choice === 'lean' ? lean : mid.standard);
  if (choice === 'entry') return s.use(onEntry(target).when(e => e.id !== 0 && application(e)));
  const policy = onInstall(target).when(application);
  if (choice !== 'separate') policy.groupBy(unit => unit.file);
  s.use(policy);
}

const s = choice === 'build' ? phase('boot', () => new Session())
  : phase('restore', () => restore(readFileSync(image), install));
const h = s.world.heap;
function sample(name) {
  const { native, programs, heap } = s.describe();
  const { linked, released, invocations, entries, bytes, liveBytes, kernelHits, wordsIn, wordsOut } = native;
  record.samples[name] = { programs, linked, released, invocations, entries, bytes, liveBytes, kernelHits,
    wordsIn, wordsOut, objects: heap.objects, used: heap.usedWords, capacity: heap.capacityWords,
    rss: process.memoryUsage().rss };
}

function run(name, n, count = 1) {
  const symbol = s.world.intern(name + '-BATCH');
  const size = h.integer(BigInt(n));
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const packet = s.call(symbol, size);
    assert.equal(packet.length, 1);
    sum += Number(h.integerValue(packet[0]));
  }
  assert(Number.isSafeInteger(sum));
  return sum;
}

try {
  if (choice === 'build') {
    const text = readFileSync(file, 'utf8');
    const unit = phase('compile', () => s.compile(text, source));
    const bytes = phase('encode', () => unit.encode());
    record.portable = bytes.byteLength;
    phase('load', () => s.load(CompiledFile.decode(bytes)));
    s.evaluate('(defun vm-only (x) (1+ x))', 'unrelated.lisp');
    const saved = phase('save', () => s.image().entry('COMMON-LISP-USER', 'INLINE-BATCH').save());
    writeFileSync(image, saved);
    sample('saved');
  } else {
    sample('ready');
    record.results.first = phase('first', () => run('INLINE', 256));
    sample('first');
    const rest = ['NUMERIC', 'TRIANGULAR', 'SIMPLEX', 'RASTER', 'PROMOTE', 'STORE'];
    phase('others', () => {
      for (const name of rest) record.results[name] = run(name, 256);
      record.results.vm = Number(h.integerValue(s.call(s.world.intern('VM-ONLY'), h.integer(41n))[0]));
    });
    sample('called');
    // r10529 had a 32-call VM calibration batch for both programs. Keep that
    // exact amount of work even for faster policies in this deployment trial.
    record.repeats = timed ? 32 : 1;
    record.results.batch = phase('batch', () =>
      run('INLINE', 256, record.repeats) + run('NUMERIC', 256, record.repeats));
    sample('repeated');
    // Replace the provider in the VM, verify late binding through the old
    // caller. Keep the old function alive across the first collection.
    const old = s.world.symbol(s.world.intern('AFFINE-NORM')).function.get();
    const release = h.roots(() => [old]);
    s.use();
    phase('edit', () => s.evaluate('(defun affine-norm (x y) 7)', 'edit.lisp'));
    h.collect();
    record.results.edited = run('NUMERIC', 3);
    record.results.old = Number(h.integerValue(s.call(old, h.integer(1n), h.integer(2n))[0]));
    sample('held');
    release();
    h.collect();
    sample('partial');
    phase('replace', () => {
      for (const name of ['INLINE', ...rest])
        s.evaluate('(defun ' + name + '-batch (n) n)', 'edit.lisp');
      h.collect();
    });
    sample('replaced');
    assert.equal(record.samples.replaced.liveBytes, 0);
    record.results.after = run('INLINE', 256);
  }
} finally { phase('close', () => s.close()); }
sample('closed');
assert.equal(record.samples.closed.liveBytes, 0);
assert.equal(record.samples.closed.linked, record.samples.closed.released);
record.peakKiB = process.resourceUsage().maxRSS;
console.log(JSON.stringify(record));
