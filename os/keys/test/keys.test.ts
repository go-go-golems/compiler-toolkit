import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exchange, pair } from '../src/index.ts';

test('restored read consults current authority', async () => {
  const allowed = await exchange('after'), denied = await exchange('before');
  assert.equal(allowed.result, 42);
  assert.equal(denied.handle, allowed.handle);
  assert.equal(denied.denied, true);
  assert.equal(denied.reads, 0);
  assert.equal(allowed.reads, 1);
});

test('no cross-process lookup or right amplification', async () => {
  const k = pair();
  await assert.rejects(k.receiver.call(k.outbox, 'give', k.source), /Unknown local/);
  await assert.rejects(k.receiver.call(k.source, 'read', null), /Authority/);
  await k.sender.call(k.outbox, 'give', k.source);
  const h = await k.receiver.call(k.inbox, 'take', null);
  assert.throws(() => k.receiver.derive(h, 'next', ['write']), /amplify/);
  await assert.rejects(k.receiver.call(h, 'write', 7), /Authority/);
  assert.equal(k.inspect().document, 42);
});

test('revocation cancels an already queued read', async () => {
  const k = pair();
  await k.sender.call(k.outbox, 'give', k.source);
  const h = await k.receiver.call(k.inbox, 'take', null);
  const pending = k.receiver.call(h, 'read', null);
  k.revoke();
  await assert.rejects(pending, /Revoked/);
  assert.equal(k.receiver.describe()[h].live, false);
  assert.equal(k.inspect().reads, 0);
});
