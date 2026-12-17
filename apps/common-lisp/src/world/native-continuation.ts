import type { NativeWindow } from '@go-go-golems/ctk-run';
import type { Executable, Linkage, Request, SuspendedFrame, Suspension } from './backend.ts';
import type { Word } from './heap.ts';
import { header } from './native-abi.ts';
import { attempts } from './native-loop.ts';
import { packStack, stackWords, stopAt, type StackCall, type StackLayout } from './native-stack.ts';
import type { World } from './world.ts';

// Only a live binding installed by this backend has a compatible entry.
// The index cannot keep executables, other group members or pools alive.
interface Binding {
  target: NativeWindow;
  data: BigInt64Array;
  layouts: readonly (StackLayout | undefined)[];
}
export const windows = new WeakMap<Executable, Binding>();

interface Segment {
  binding: Binding;
  layout: StackLayout;
  owner?: Word;
  depth: number;
  budget: number;
  waiting?: { base: number; call: StackCall };
}

function* live(segments: Segment[], frames?: SuspendedFrame[]) {
  for (const s of segments)
    yield* stackWords(s.layout, s.binding.data, s.owner, !!s.waiting, frames);
}

// Return to the same compiler-approved site for both service and peer
// packets. The checked count, not the old contents of the tail, is live.
function deliver(s: Segment, base: number, call: StackCall, packet: readonly Word[], nil: Word) {
  const { layout: l, binding: { data } } = s;
  const offset = base + l.packets + call.start * l.packetSize;
  data[offset] = BigInt(packet.length);
  if (!packet.length) data[offset + 1] = nil;
  for (let i = 0; i < packet.length; i++) data[offset + 1 + i] = packet[i];
  data[l.enabled] = BigInt(call.continuation + 2);
}

/** A segment is borrowed only during this synchronous operation. Calls to
 * user code or machine effects can happen only after all live records have
 * been published. Successful continuations inspect the current top alone. */
export function runStack(world: World, linkage: Linkage, binding: Binding,
    layout: StackLayout, wordsIn: number): Request {
  const { heap, nil } = world;
  const segments: Segment[] = [{ binding, layout, depth: 0, budget: layout.budget }];
  let borrowed: Set<Binding> | undefined;
  const chain: Suspension = { frames: [], calls: 0, peak: 0, full: false, services: 0, peers: 0,
    redirects: 0, invocations: 0, scans: 0 };
  let steps = 0, fast = 0, wordsOut = 0;
  function checked(value: Word) {
    heap.kind(value);
    wordsOut++;
    return value;
  }
  function* roots() {
    chain.scans++;
    yield* live(segments);
  }
  for (;;) {
    const s = segments[segments.length - 1];
    const { layout: l, binding: { data, target } } = s;
    const id = l.members[0].id;
    data[l.calls] = BigInt(chain.calls + chain.services);
    data[l.redirects] = data[header.steps] = data[header.fast] = 0n;
    target.invoke(id, data);
    const { base, top, peak, pc, point } = stopAt(l, data);
    chain.invocations++;
    chain.calls = Number(data[l.calls]) - chain.services;
    chain.redirects += Number(data[l.redirects]);
    chain.peak = Math.max(chain.peak, s.depth + peak);
    steps += Number(data[header.steps]);
    fast += Number(data[header.fast]);

    if (!top && l.root.functions[id].instructions[pc].op === 'done') {
      if (segments.length === 1) break;
      const parent = segments[segments.length - 2], wait = parent.waiting!;
      const offset = base + l.packets, count = Number(data[offset]);
      if (count < 0 || count >= l.packetSize) throw Error('invalid native result width');
      // The DONE itself remains pending on overflow. Ordinary return can
      // transfer a packet of any width, without replaying the child.
      if (count >= parent.layout.packetSize) break;
      const packet = Array.from({ length: count }, (_, i) => checked(data[offset + 1 + i]));
      deliver(parent, wait.base, wait.call, packet, nil);
      wordsIn += count;
      steps++;
      parent.waiting = undefined;
      borrowed!.delete(s.binding);
      segments.pop();
      continue;
    }
    const { call } = point;
    if (!call) break;
    if (data[l.full] || chain.calls + chain.services >= attempts) {
      chain.full = true;
      break;
    }
    const at = (index: number) => base + l.packets + (call.start + index) * l.packetSize;
    const primary = (i: number) => {
      const offset = at(i);
      if (data[offset] !== 1n) throw Error('expected one native call operand');
      return checked(data[offset + 1]);
    };
    const fn = primary(0);
    const lane = call.direct !== undefined ? l.cells.get(call.direct) : undefined;
    if (lane !== undefined && fn !== data[lane]) break;
    const original = lane !== undefined && data[lane + 1] === 1n;
    if (call.indirect && !original) break;
    const service = original && !call.indirect && linkage.service?.(fn);
    if (service) {
      const args = Array.from({ length: call.count }, (_, i) => primary(i + 1));
      // The provider is lazy. An allocation without a collection does not
      // walk the suspended callers. A collection can run metadata callbacks.
      const release = service.allocates ? heap.roots(roots) : undefined;
      let values: Word[];
      chain.services++;
      try { values = service.invoke(args); }
      catch (fault) { chain.completed = { fault }; break; }
      finally { release?.(); }
      if (chain.scans || values.length >= l.packetSize) {
        chain.completed = { values };
        break;
      }
      deliver(s, base, call, values, nil);
      wordsIn += values.length;
      steps++;
      continue;
    }
    const owner = call.indirect ? primary(1) : fn;
    const entry = linkage.entry?.(owner);
    if (!entry) break;
    const peer = windows.get(entry.executable);
    const next = peer?.layouts[entry.id];
    const skip = Number(call.indirect), argc = call.count - skip;
    if (!peer || !next || next.members[0].arity !== argc) break;
    const budget = Math.min(next.budget, s.budget - (top + 1) * l.stride);
    borrowed ??= new Set([binding]);
    if (borrowed.has(peer) || next.stride > budget) {
      chain.full = true;
      break;
    }
    const values = Array.from({ length: argc }, (_, i) => primary(i + skip + 1));
    const packed = packStack(next, world, linkage, { target: owner, values }, peer.data, budget);
    if (packed === undefined) break;
    s.waiting = { base, call };
    borrowed.add(peer);
    segments.push({ binding: peer, owner, layout: next, depth: s.depth + top + 1, budget });
    wordsIn += packed;
    steps++;
    chain.calls++;
    chain.peers++;
    chain.redirects += skip;
  }

  const frames: SuspendedFrame[] = [];
  for (const value of live(segments, frames)) checked(value);
  chain.frames = frames;
  return { pc: frames[frames.length - 1].pc, invoked: true, steps, fast, misses: 0,
    kernel: 0, wordsIn, wordsOut, chain };
}
