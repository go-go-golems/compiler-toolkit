// Evaluate documentation at the owner. Only the returned records cross the worker boundary.
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Tjs } from '@go-go-golems/ctk-js';
import { MAX_CALLEE } from '../../../../../../apps/js/src/inline.ts';

export function help({limit = MAX_CALLEE} = {}) {
  const docs = new Map();
  const component = name => ({
    doc(spec) { docs.set(name, () => ({ name, ...(typeof spec === 'function' ? spec({limit}) : spec) })); return this; },
  });
  const guard = Tjs.opNamed('untag_int32');
  component('untag_int32').doc({
    signature: 'untag_int32(tagged, frame) -> int32', arity: guard.args,
    source: 'apps/js/src/tjs.ts#untag_int32', summary: 'Resume from the frame if conversion would lose information.',
  });
  component('maxCallee').doc(({limit}) => ({
    signature: 'maxCallee(bytes)', source: 'apps/js/src/inline.ts#MAX_CALLEE',
    summary: 'Consider hot callees up to ' + limit + ' bytes.', value: limit,
  }));
  return Array.from(docs.values(), resolve => resolve());
}
if (!isMainThread) parentPort.postMessage(help(workerData));
else if (process.argv[1]?.endsWith('/04-help.mjs')) console.log(JSON.stringify(help()));
