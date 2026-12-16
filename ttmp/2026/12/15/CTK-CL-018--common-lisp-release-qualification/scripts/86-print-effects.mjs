// Controlled diagnostic selections. Their observations do not belong
// in the whole-chapter identity ledger.
import assert from 'node:assert/strict';
import { native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { withRegistry } from './02-registry.mjs';

const [selection, ...args] = process.argv.slice(2);
withRegistry(args, ({ s, entries, previous }) => {
  const w = s.world, run = w.package('REGRESSION-TEST').find('DO-TEST');
  let out = '';
  s.output(text => { out += text; });
  function dispatch() {
    const [fn, selected, initial] = s.evaluate(`
      (multiple-value-bind (fn selected) (pprint-dispatch 'a)
        (values fn selected (eq *initial-print-pprint-dispatch* *print-pprint-dispatch*)))`);
    console.log('DISPATCH', JSON.stringify({
      selected: selected !== w.nil, identity: fn === w.cl('IDENTITY'), initial: initial !== w.nil,
    }));
  }
  function observe(name) {
    const symbol = entries.get(name);
    assert(symbol, name);
    out = '';
    const answer = s.call(run, symbol);
    assert.equal(answer.length, 1);
    assert(answer[0] === w.nil || answer[0] === symbol);
    console.log('OBSERVE', JSON.stringify([name, answer[0] === symbol, out]));
    return answer[0] === symbol;
  }
  if (selection === 'services') {
    const names = [...entries.keys()].filter(name => name === 'PRINT-LINES.1' || /^PRINT-.*\.INIT\.1$/.test(name));
    assert.equal(names.length, 1 + 11); // print-lines.lsp and printer-control-vars.lsp
    const events = [];
    s.use(native(nativeWindow).observe(({ op, invoked }) => events.push({ op, invoked })));
    for (const name of names) {
      events.length = 0;
      const before = s.describe().native;
      assert.ok(observe(name), name);
      const after = s.describe().native;
      const entries = after.entries - before.entries, calls = after.invocations - before.invocations;
      assert.equal(after.regions - before.regions, events.length);
      assert.equal(calls, events.filter(event => event.invoked).length);
      console.log('SERVICE', JSON.stringify({ name, entries, calls, events }));
    }
    w.heap.verify();
    return;
  }
  if (selection === 'decimal-vm' || selection === 'decimal-native') {
    const names = [...entries.keys()].filter(name => previous.get(name)?.chapter === 'printer' &&
      /^FORMAT(?:TER)?\.[FE]\./.test(name));
    // The historical inventory has 56 F names and 26 E names.
    assert.equal(names.length, 56 + 26);
    if (selection === 'decimal-native') s.use(native(nativeWindow));
    let passed = 0, entered = 0;
    for (const name of names) {
      const before = s.describe().native.invocations;
      if (observe(name)) passed++;
      if (s.describe().native.invocations > before) entered++;
    }
    w.heap.collect();
    w.heap.verify();
    console.log('DECIMAL', selection, names.length, passed, entered);
    assert.equal(entered, selection === 'decimal-native' ? names.length : 0);
    return;
  }
  if (selection === 'suffix') {
    const start = 'FORMAT.A.58';
    const names = [...entries.keys()].filter(name => previous.get(name)?.chapter === 'printer');
    const index = names.indexOf(start);
    assert(index >= 0);
    for (const name of names.slice(index)) {
      console.log('BEFORE', name);
      observe(name);
    }
    console.log('SUFFIX', names.length - index);
    return;
  }
  assert.equal(selection, 'effects');
  dispatch();
  const before = observe('PPRINT-FILL.4');
  const priority = observe('SET-PPRINT-DISPATCH.ERROR.4');
  dispatch();
  const after = observe('PPRINT-FILL.4');
  w.heap.collect();
  w.heap.verify();
  assert.deepEqual({ before, priority, after }, { before: true, priority: true, after: true });
});
