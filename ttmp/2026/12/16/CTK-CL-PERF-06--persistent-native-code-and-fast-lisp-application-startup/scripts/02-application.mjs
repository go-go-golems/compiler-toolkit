// A single fresh process per operation. The controller owns clock policy,
// source trees, image and store directories. Never read executable data from Lisp.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Session, native, onInstall, restore } from '@go-go-golems/ctk-common-lisp';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { nativeWindow, windowStore } from '@go-go-golems/ctk-run/window';

const [work, base, image, directory, build, mode, choice, generation] = process.argv.slice(2);
const timed = mode !== 'check';
const record = { work, mode, choice, generation, arch:process.arch, version:process.version, phases:{}, groups:[] };
const scalar = work === 'scalar', asdf = work === 'asdf';
const files = asdf ? nodeFiles(base) : undefined;
let app;

function phase(name, action) {
  if (!timed) return action();
  const cpu = process.cpuUsage(), start = performance.now();
  const profile = mode === 'profile' && tk.instruments.time().groupBy(e => e.kind + '/' + (e.slot ?? e.name));
  const answer = profile ? tk.instrument(profile, action) : action();
  const ms = performance.now() - start;
  const { user, system } = process.cpuUsage(cpu);
  const stages = profile ? [...profile.passes.values()].filter(e => e.name.startsWith('stage/')) : undefined;
  record.phases[name] = { ms, cpuMs: (user + system) / 1000, stages };
  return answer;
}

function services(s, role) {
  if (asdf) {
    app = systems(s.readEval(), files).sources('/sample').artifacts('/cache/', 'perf06-application');
    if (role !== 'build') app.resume();
  } else if (!scalar) {
    // The producer and first publisher share registration order. The fresh
    // receiver reverses it and supplies a different implementation.
    const names = ['SERVICE', 'DISTRACTOR'];
    if (role === 'warm') names.reverse();
    for (const name of names) s.platform().install(s.world.intern(name), 0, () =>
      [s.world.heap.integer(name === 'DISTRACTOR' ? -1n : role === 'warm' ? 50n : 40n)]);
  }
}

function asNumber(s, packet) {
  assert.equal(packet.length, 1);
  return Number(s.world.heap.integerValue(packet[0]));
}

function buildASDF(s) {
  const plan = [], events = [];
  app.observe(e => {
    if (e.operation === 'compile-op' && e.outcome === 'done') events.push(e.component);
  });
  function load(phaseName, expected, prior, expectedFiles) {
    events.length = 0;
    phase(phaseName, () => app.load('sample'));
    assert.deepEqual([...events].sort(), [...expectedFiles].sort());
    const current = asNumber(s, s.evaluate('(sample:answer)'));
    assert.equal(current, expected);
    const old = prior && asNumber(s, s.call(prior.code));
    if (prior) assert.equal(old, prior.answer);
    const count = asNumber(s, s.evaluate('sample::*loaded*'));
    plan.push({ phaseName, compiled: [...events], current, old, count });
  }
  function edit(file, old, replacement) {
    const path = join(base, 'sample', file + '.lisp'), st = statSync(path);
    const text = readFileSync(path, 'utf8');
    assert(text.includes(old));
    writeFileSync(path, text.replace(old, replacement));
    utimesSync(path, st.atime, st.mtime);
  }
  function save(revision) {
    const saved = phase('save-' + revision, () => s.image().entry('SAMPLE','ANSWER').save());
    writeFileSync(image + revision, saved);
  }
  phase('boot-asdf', () => app.boot());
  load('initial', 42, undefined, ['package', 'macro', 'helper', 'consumer', 'independent']);
  save('base');
  const code = s.world.symbol(s.world.package('SAMPLE').find('ANSWER')).function.get();
  const release = s.world.heap.roots(() => [code]);
  try {
    load('current', 42, { code, answer:42 }, []);
    edit('macro', 'x 1', 'x 2');
    load('macro', 43, { code, answer:42 }, ['macro', 'consumer']);
    save('macro');
    edit('helper', 'x 1', 'x 3');
    load('helper', 45, { code, answer:44 }, ['helper', 'consumer']);
    save('helper');
    assert.deepEqual(plan.map(e => e.count), [1,1,2,3]);
    record.plan = plan;
  } finally { release(); }
}

function produce() {
  const s = phase('session', () => new Session());
  try {
    services(s, choice);
    if (asdf) return buildASDF(s);
    if (scalar) {
      const source = readFileSync(base, 'utf8');
      const unit = phase('compile', () => s.compile(source, 'application.lisp'));
      phase('load', () => s.load(unit));
      s.evaluate('(defun vm-only (x) (1+ x))', 'unrelated.lisp');
    } else {
      s.evaluate(`(defvar *advance*) (defvar *read*)
        (let ((count 0))
          (setq *advance* (lambda () (incf count)) *read* (lambda () count)))
        (defun application () (+ (funcall *advance*) (funcall *read*) (service)))`, 'application.lisp');
    }
    const bytes = phase('save', () => s.image().entry('COMMON-LISP-USER', scalar ? 'INLINE-BATCH' : 'APPLICATION').save());
    writeFileSync(image + 'base', bytes);
  } finally { s.close(); }
}

function consume() {
  // The ASDF fixture selects three files in each of three generations.
  // Allow one largest PERF-03 image (69,616 bytes) plus digest per group.
  const store = choice === 'vm' || choice === 'plain' ? undefined :
    windowStore(directory, build, 3 * 3 * (69616 + 32));
  const keys = new Set();
  function bind(s) {
    services(s, choice);
    if (choice === 'vm') return;
    const link = (unit, widths) => {
      const before = store?.describe();
      const code = (store?.link ?? nativeWindow)(unit, widths);
      const hit = !!store && store.describe().hits !== before.hits;
      record.groups.push({ file:[...keys][record.groups.length], bytes:code.bytes, hit });
      return code;
    };
    s.use(onInstall(native(link))
      .when(unit => asdf ? /^\/sample\/(helper|consumer|independent)\.lisp$/.test(unit.file)
                          : unit.file === 'application.lisp')
      .groupBy(unit => { keys.add(unit.file); return unit.file; }));
  }
  const data = phase('read', () => readFileSync(image + generation));
  const s = phase('restore', () => restore(data, bind));
  try {
    const args = scalar ? [s.world.heap.integer(256n)] : [];
    const start = () => asNumber(s, s.start(...args));
    record.first = phase('first', start);
    console.log('ANSWER', record.first); // The parent measures launch through this line.
    record.second = phase('second', start);
    record.native = s.describe().native;
    record.programs = s.describe().programs;
    record.store = store?.describe();
    if (store) delete record.store.directory;
    const expected = choice === 'vm' ? 0 : asdf ? 3 : 1;
    assert.equal(record.native.linked, expected, JSON.stringify({keys:[...keys], record}));
    assert.equal(record.native.invocations > 0, choice !== 'vm');
    if (choice === 'warm' && generation === 'base') assert.equal(record.store.hits, expected);
    if (choice === 'empty') assert.equal(record.store.published, expected);
    if (asdf) {
      assert.deepEqual(app.actions().describe(), []);
      record.independent = asNumber(s, s.evaluate('(sample::independent)'));
      record.loaded = asNumber(s, s.evaluate('sample::*loaded*'));
      if (choice === 'warm') assert(record.groups.find(g => g.file.endsWith('independent.lisp')).hit);
    }
    if (scalar) {
      const h = s.world.heap, symbol = s.world.intern('AFFINE-NORM');
      const old = s.world.symbol(symbol).function.get(), release = h.roots(() => [old]);
      try {
        s.use();
        s.evaluate('(defun affine-norm (x y) 7)', 'edit.lisp');
        h.collect();
        record.edit = asNumber(s, s.call(s.world.intern('NUMERIC-BATCH'), h.integer(3n)));
        record.old = asNumber(s, s.call(old, h.integer(1n), h.integer(2n)));
      } finally { release(); }
    }
  } finally {
    phase('close', () => s.close());
    const { linked, released, liveBytes } = s.describe().native;
    assert.equal(released, linked);
    assert.equal(liveBytes, 0);
  }
}
try {
  if (choice === 'build') produce();
  else consume();
} finally { files?.close(); }
record.peakKiB = process.resourceUsage().maxRSS;
console.log('RECORD', JSON.stringify(record));
