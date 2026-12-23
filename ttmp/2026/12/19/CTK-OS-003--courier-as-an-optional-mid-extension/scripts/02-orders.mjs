import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { Process, planStops, web } from '@go-go-golems/ctk-courier';
import { sum } from '../../../../../../os/courier/examples/programs.ts';

for (const late of [false, true]) for (const first of ['plain', 'stopping']) {
  const program = sum({ late });
  const plain = () => {
    let stops = 0;
    const instance = instantiateWeb(wasmBinary(program), { os: { suspend() { stops++; } } });
    return { result: instance.exports.outer(10), stops };
  };
  const stopping = () => {
    const guest = planStops(program).lower();
    const p = Process.start(guest, web, 'outer', [10]);
    let stops = 0;
    while (p.request) {
      if (p.request.n === 2) console.log('MIDDLE', new TextDecoder().decode(p.image()));
      stops++;
      p.reply();
    }
    p.close();
    return { result: p.results[0], stops };
  };
  const [x, y] = first === 'plain' ? [plain(), stopping()] : [stopping(), plain()];
  assert.deepEqual(x, y);
  assert.deepEqual(x, { result: late ? 505 : 495, stops: 3 });
  console.log('ORDER', JSON.stringify({ first, late, ...x }));
}
execFileSync(process.execPath, ['--conditions=ctk-source', process.argv[2], 'check'], { stdio: 'inherit' });
