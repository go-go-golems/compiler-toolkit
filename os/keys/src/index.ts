import { Kernel, empty } from '@go-go-golems/ctk-pulse/kernel';
import type { Grant } from '@go-go-golems/ctk-pulse/kernel';
import { Process, planStops, web } from '@go-go-golems/ctk-courier';
import { assemble } from '@go-go-golems/ctk-courier/examples';

// A table stays in the host. Only its indices are guest values. Never reuse a slot.
export class Handles {
  private readonly slots: Grant[] = [];
  private readonly broker: Kernel;
  constructor(broker: Kernel) { this.broker = broker; }
  install(grant: Grant) {
    if (!this.broker.valid(grant)) throw Error('Invalid grant');
    return this.slots.push(grant) - 1;
  }
  private lookup(h: number) {
    if (!Number.isInteger(h) || h < 0 || h >= this.slots.length) throw Error('Unknown local handle');
    return this.slots[h];
  }
  derive(h: number, recipient: string, methods: string[]) {
    const parent = this.lookup(h);
    return this.broker.grant(parent.owner, recipient, parent.to, methods, parent);
  }
  async call(h: number, method: string, payload: unknown) {
    return this.broker.send(this.lookup(h), method, payload);
  }
  describe() {
    return this.slots.map((g, slot) => ({
      slot, target: g.to, methods: [...g.methods], live: this.broker.valid(g),
    }));
  }
}

export function pair() {
  const broker = new Kernel(), owner = broker.owner('pair');
  const sender = new Handles(broker), receiver = new Handles(broker);
  let document = 42, reads = 0;
  let pending: Grant | undefined;
  broker.endpoint('document', {
    read: { check: empty, run: () => { reads++; return document; } },
    write: { check: Number.isInteger, run: value => { document = value; } },
  });
  broker.endpoint('mailbox', {
    give: {
      check: Number.isInteger,
      run: slot => {
        if (pending) throw Error('Mailbox full');
        pending = sender.derive(slot, 'receiver', ['read']);
      },
    },
    take: {
      check: empty,
      run: () => {
        if (!pending) throw Error('Mailbox empty');
        const child = pending;
        pending = undefined;
        return receiver.install(child);
      },
    },
  });
  const root = broker.grant(owner, 'sender', 'document', ['read', 'write']);
  const source = sender.install(root);
  const outbox = sender.install(broker.grant(owner, 'sender', 'mailbox', ['give']));
  const inbox = receiver.install(broker.grant(owner, 'receiver', 'mailbox', ['take']));
  return {
    sender, receiver, source, outbox, inbox, revoke: () => broker.revoke(root),
    inspect: () => ({ document, reads, events: broker.events.map(({ from, to, method, phase }) => ({ from, to, method, phase })) }),
  };
}

const producer = `(module
  (import "keys" "give" (func $give (param i32 i32)))
  (func (export "send") (param i32 i32) local.get 0 local.get 1 call $give))`;
const consumer = `(module
  (import "keys" "take" (func $take (param i32) (result i32)))
  (import "keys" "read" (func $read (param i32) (result i32)))
  (func (export "receive") (param i32) (result i32) local.get 0 call $take call $read))`;

/** Replace the receiver's execution instance at the pending read. */
export async function exchange(revoke: 'before' | 'after') {
  const k = pair();
  const source = planStops(await assemble('sender', producer)).lower();
  const target = planStops(await assemble('receiver', consumer)).lower();
  const a = Process.start(source, web, 'send', [k.outbox, k.source]);
  let b = Process.start(target, web, 'receive', [k.inbox]);
  try {
    const [channel, slot] = a.request!.args as number[];
    await k.sender.call(channel, 'give', slot);
    a.reply();
    b.reply([await k.receiver.call(Number(b.request!.args[0]), 'take', null)]);
    const image = b.freeze();
    b = Process.thaw(target, web, image);
    const handle = Number(b.request!.args[0]);
    if (revoke === 'before') k.revoke();
    let denied = false;
    try {
      b.reply([await k.receiver.call(handle, 'read', null)]);
    } catch (e) {
      if (!(e instanceof Error && e.message === 'Authority denied')) throw e;
      denied = true;
    }
    if (revoke === 'after') k.revoke();
    return { revoke, handle, imageBytes: image.length, denied, result: b.results?.[0], ...k.inspect() };
  } finally {
    a.close();
    b.close();
  }
}
