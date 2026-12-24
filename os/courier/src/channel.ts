// Each trusted worker pipe has one home-assigned identity. Numbers correlate retries.
import type { Readable, Writable } from 'node:stream';
import type { Worker } from './authority.ts';
import type { Home } from './home.ts';
import { IMAGE_LIMIT } from './image.ts';
import { receive } from './node.ts';
import type { Reply, Send } from './node.ts';
import { pack, unpack } from './wire.ts';

// One image (base64 expansion 4/3) plus room for its envelope. Also caps code and service messages.
const MAX_LINE = 2 * IMAGE_LIMIT;
function lines(from: Readable, handle: (record: string) => void) {
  let pending = '';
  from.setEncoding('utf8');
  from.on('data', (chunk: string) => {
    const parts = chunk.split('\n');
    for (const [i, part] of parts.entries()) {
      if (pending.length + part.length > MAX_LINE) { from.destroy(); return; }
      pending += part;
      if (i + 1 < parts.length) {
        const line = pending;
        pending = '';
        handle(line);
      }
    }
  });
}

export function attach(home: Home, owner: Worker, from: Readable, to: Writable): void {
  lines(from, line => {
    let number: number, reply: Reply;
    try {
      const [n, message] = unpack(line);
      [number, reply] = [n, receive(home, owner, message)];
    } catch {
      return; // ignore a shell banner
    }
    to.write(`${pack([number, reply])}\n`);
  });
}

export function connect(from: Readable, to: Writable): Send {
  const waiting = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>();
  let next = 0, gone = false;
  const lost = () => new Error('the home has closed the channel');
  lines(from, line => {
    const [number, reply] = unpack(line);
    waiting.get(number)?.resolve(reply);
    waiting.delete(number);
  });
  const close = () => {
    gone = true;
    for (const { reject } of waiting.values()) reject(lost());
    waiting.clear();
  };
  from.on('end', close).on('close', close);
  return message => new Promise((resolve, reject) => {
    if (gone) return reject(lost());
    waiting.set(++next, { resolve, reject });
    to.write(`${pack([next, message])}\n`);
  });
}
