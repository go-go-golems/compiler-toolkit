import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNodeAddon } from '@go-go-golems/ctk-run/native';
import { Heap, isHandle, type Marking, type Tracing, type Word } from './world/heap.ts';

type Advance = (arena: BigInt64Array, starts: Float64Array, types: Uint8Array, buckets: Uint32Array,
  strong: Uint8Array, symbols: BigInt64Array, watch: Uint8Array, slots: Uint8Array, queue: Uint32Array) => void;

let loaded: Advance | undefined;

/** @internal Compile once on demand. Only the callback-free scan loop runs in C. */
export function scanner(): Advance {
  if (loaded) return loaded;
  const directory = mkdtempSync(join(tmpdir(), 'ctk-heap-'));
  try {
    const source = fileURLToPath(new URL('world/heap-scan.c', import.meta.url));
    const addon = buildNodeAddon(join(directory, 'scan.node'), ['-std=c11', source]);
    const advance: Advance = createRequire(import.meta.url)(addon);
    loaded = advance;
    return advance;
  } finally { rmSync(directory, { recursive: true }); }
}

function scan(graph: Tracing): Marking {
  const { arena, starts, types, strong, weakKind, buckets, metadata } = graph;
  const n = types.length;
  const watch = new Uint8Array(n), hosts: Word[] = [];
  for (const w of metadata.keys()) {
    if (isHandle(w)) watch[graph.slot(w)] = 1;
    else hosts.push(w);
  }
  // Host-only owners follow arena slots in the same queue. Sorting gives
  // the C scanner exact identity tests for symbols and other immediate words.
  const symbols = BigInt64Array.from(hosts).sort();
  const ids = new Map<Word, number>();
  for (let i = 0; i < symbols.length; i++) ids.set(symbols[i], n + i);
  const owners = new Set<Word>(), weak: number[] = [];
  const slots = new Uint8Array(n + symbols.length);
  const queue = new Uint32Array(2 + slots.length); // head, tail, then identities
  const mark = (word: Word) => {
    const i = isHandle(word) ? graph.slot(word) : ids.get(word);
    if (i !== undefined && !slots[i]) {
      slots[i] = 1;
      queue[2 + queue[1]++] = i;
    }
  };
  graph.roots(mark);
  const advance = scanner();
  while (queue[0] < queue[1]) {
    const i = queue[2 + queue[0]];
    if (i < n && !watch[i]) {
      advance(arena, starts, types, buckets, strong, symbols, watch, slots, queue);
      continue;
    }
    // No native pointer is borrowed while a provider or iterator runs.
    // The current owner's extra edges precede its in-arena strong fields.
    const w = i < n ? arena[starts[i]] : symbols[i - n];
    if (i < n) watch[i] = 0;
    else queue[0]++;
    owners.add(w);
    for (const child of metadata.get(w)!.edges()) mark(child);
  }
  for (let i = 0; i < n; i++) if (slots[i] && types[i] === weakKind) weak.push(starts[i] + 1);
  return { slots, owners, weak };
}

/** A Node-hosted heap with the same roots, word layout and publication path. */
export class NativeHeap extends Heap {
  protected override scan = scan;
}
