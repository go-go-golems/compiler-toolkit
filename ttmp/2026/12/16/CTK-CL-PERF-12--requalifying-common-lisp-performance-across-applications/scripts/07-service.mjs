// Copied next to 50-ctk.mjs in each staged release. The comparison runs its
// old and new compiler from separate offline installations.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { native, onEntry, onInstall, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow, windowStore } from '@go-go-golems/ctk-run/window';
import { serve, application } from './50-ctk.mjs';

const [mode, trial, action] = process.argv.slice(2);
const spec = JSON.parse(readFileSync('policy.json','utf8'));
const train = action==='train';
const grouped = ['size','publish','hit','replace'].includes(action);
const qualified = train || grouped;
const owner = qualified ? (await import('@go-go-golems/ctk-common-lisp/node-feedback')).feedback : undefined;
const info = {accepted:[],build:spec.build,seed:spec.seed};
let image, store, collecting = false;

function open(bytes,configure) {
  if (qualified) image = owner(bytes,train ? undefined : readFileSync('observations.bin'));
  const s = image ? image.restore(configure) : restore(bytes,configure);
  // PERF-11 demonstrated that the saved seed affects exactly two modules.
  // Use the same fresh counter in both releases and all experimental arms.
  s.evaluate('(setf cl:*random-state* #S(cl:random-state :counter '+spec.seed+'))');
  return s;
}

function configure(session,engine,selected) {
  if (train) {
    session.use(onEntry(native(nativeWindow)).when(e=>{
      if (collecting) image.record(e);
      return false;
    }));
    return () => { collecting = !collecting; };
  }
  if (action==='plain') { assert.equal(mode,'vm'); return; }
  // Frozen calibration rule from PERF-10. Avoid pool ordinals altogether.
  const eligible = e => e.id!==0 && (application(e) || spec.spans[e.file]?.includes(e.start)===true);
  if (!grouped) {
    assert.equal(action,'entry');
    const backend = native(nativeWindow);
    session.use(onEntry(backend).when(eligible));
    return;
  }
  assert.equal(mode,'group');
  const chosen = image.programs().filter(p=>p.functions().map(eligible).some(Boolean));
  if (spec.capacity !== undefined) store = windowStore(spec.directory,spec.build,spec.capacity);
  const backend = native(store ? store.link : nativeWindow).stack(spec.words);
  const plan = onInstall(unit=>{
    info.accepted.push(unit.program);
    return backend;
  }).when(u=>u.program!==undefined && chosen.has(u.program))
    .groupBy(unit=>{selected.push(unit.file);return unit.file;});
  session.use(plan);
  info.keys = chosen.map(p=>p.key);
  info.plan = plan.describe();
}

await serve(mode,trial,configure,open);
if (train) {
  assert(!collecting);
  writeFileSync('observations.bin',image.save());
}
if (image) info.observation=image.describe();
if (store) {
  const {directory,...accounting} = store.describe();
  info.store = accounting;
}
writeFileSync('identity.json',JSON.stringify(info));
