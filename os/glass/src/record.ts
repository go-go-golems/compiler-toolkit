// Capture is the only part of Glass that imports a home or reads a file.
import { readFileSync } from 'node:fs';
import { Home, identity, persistent, planStops, readDecisions, receive, serve, web } from '@go-go-golems/ctk-courier';
import type { Decision } from '@go-go-golems/ctk-courier';
import { tree, wat } from '@go-go-golems/ctk-courier/examples';
import type { Recording } from './trace.ts';

/** Partition interleaved home decisions by process, retaining their original order. */
export function recordings(rows: readonly Decision[]): Recording[] {
  const all = new Map<string, Recording>();
  for (const row of rows) {
    if (row.t === 'spawn') {
      all.set(row.process, { start: row, id: identity(row.program), events: [] });
    } else {
      all.get(row.process)!.events.push(row);
    }
  }
  return [...all.values()];
}

export async function capture(path?: string): Promise<Recording[]> {
  if (path) return recordings(readDecisions(path));
  const rows: Decision[] = [];
  const log = new URL('log.txt', import.meta.resolve('@go-go-golems/ctk-courier/examples'));
  const home = new Home({
    files: { '/home/ada/log.txt': readFileSync(log) },
    store: { append: row => rows.push(row as Decision), close() {} },
    // Move on opposite sides of the root question in tree(3).
    place: (_, n) => n === 4 ? 'beta' : n === 12 ? 'alpha' : undefined,
  });
  try {
    home.spawn({ process: 'tree', program: planStops(tree()).text, entry: 'tree', args: [3], node: 'alpha' });
    home.spawn({ process: 'wc', program: planStops(await wat('wc.wat')).text, entry: '_start', node: 'alpha' });
    for (;;) {
      const next = home.describe().find(p => p.state === 'parked');
      if (!next) break;
      const owner = { node: next.node, worker: next.node + '-worker' };
      // The in-process transport answers in a microtask, before any retry timer can fire.
      const ask = persistent(async m => receive(home, owner, m), 0);
      await serve(ask, { open: web, more: () => !!home.work(owner.node), saveEvery: 2 });
    }
    return recordings(rows);
  } finally {
    home.close();
  }
}
