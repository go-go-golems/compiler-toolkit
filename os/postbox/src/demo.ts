import { Kernel, policy } from '@go-go-golems/ctk-pulse/kernel';
import { Handles } from '@go-go-golems/ctk-keys';
import { file } from './file.ts';
import { inspect } from './index.ts';

const broker = new Kernel();
const handles = new Handles(broker);
const owner = broker.owner('demo');
let reads = 0, position = 0;
const storage = new Uint8Array(policy.wire);
const serve = file.server({
  write(bytes) {
    if (!(bytes instanceof Uint8Array)) throw Error('Expected bytes');
    storage.set(bytes, position);
    position += bytes.length;
    return bytes.length;
  },
  seek(offset) {
    if (typeof offset !== 'bigint' || offset > BigInt(storage.length)) throw Error('Outside demo file');
    position = Number(offset);
  },
  read(length) {
    if (typeof length !== 'number') throw Error('Expected length');
    reads++;
    const bytes = storage.slice(position, position + length);
    position += bytes.length;
    return bytes;
  },
  close() {},
});
broker.endpoint('file', {
  exchange: { check: input => input instanceof Uint8Array && input.length <= policy.wire, run: serve },
});
const grant = broker.grant(owner, 'app', 'file', ['exchange']);
const h = handles.install(grant);
const client = file.client(async request => {
  const reply = await handles.call(h, 'exchange', request);
  console.log('tag', request[0], 'request', request.length, 'reply', reply.length);
  return reply;
});
console.log(file.diagram());
console.log('sequence ends', file.check(['write', 'seek', 'read', 'close']));
console.log('written', await client.write(new TextEncoder().encode('cat')));
await client.seek(0n);
const result = await client.read(3);
if (result instanceof Uint8Array) console.log('read', new TextDecoder().decode(result));
await client.close();
console.log(client[inspect]().trace.map(t => t.method + ' -> ' + t.state).join('\n'));
try { await client.read(3); } catch (err) { console.log(String(err), 'read calls', reads); }
broker.revoke(grant);
try { await handles.call(h, 'exchange', Uint8Array.of(4, 0, 0, 0)); }
catch (err) { console.log(String(err)); }
