// channel.ts — a home and a node over a pair of byte streams, one JSON line per message: `[number, message]` one way,
// `[number, reply]` the other. The home gives the channel its name, so a node cannot claim to be another.

import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import type { Home } from './home.ts';
import { receive } from './node.ts';
import type { Reply, Send } from './node.ts';
import { pack, unpack } from './wire.ts';

/** the home's side: answers what arrives from the node called `name` */
export function attach(home: Home, name: string, from: Readable, to: Writable): void {
  createInterface({ input: from }).on('line', line => {
    let number: number, reply: Reply;
    try {
      const [n, message] = unpack(line);
      [number, reply] = [n, receive(home, name, message)];
    } catch {
      return; // not a message, like a login banner: whoever sent one repeats it
    }
    to.write(`${pack([number, reply])}\n`);
  });
}

/** the node's side. Questions fail once the home has gone. */
export function connect(from: Readable, to: Writable): Send {
  const waiting = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>();
  let next = 0, gone = false;
  const lost = () => new Error('the home has closed the channel');
  createInterface({ input: from })
    .on('line', line => {
      const [number, reply] = unpack(line);
      waiting.get(number)?.resolve(reply);
      waiting.delete(number);
    })
    .on('close', () => {
      gone = true;
      for (const { reject } of waiting.values()) reject(lost());
    });
  return message => new Promise((resolve, reject) => {
    if (gone) return reject(lost());
    waiting.set(++next, { resolve, reject });
    to.write(`${pack([next, message])}\n`);
  });
}
