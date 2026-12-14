import { both, call, either, eq, fresh, list, pair, v } from '../src/index.ts';
import type { Query, Relation } from '../src/index.ts';

// A synthetic one-way transit loop. Each leg has two alternative intermediate
// stops and the branches meet again at the next interchange.
export const hubs = [
  'Central', 'Harbor', 'Park', 'Museum', 'Airport',
  'Library', 'University', 'Market', 'Theater', 'Stadium',
];
type Link = readonly [string, string];
export const network: Link[] = [];
for (const [i, from] of hubs.entries()) {
  const to = hubs[(i + 1) % hubs.length];
  for (const side of ['East', 'West']) {
    const via = from + side;
    network.push([from, via], [via, to]);
  }
}

// Leg i (one-based) adds 2^i new walks to intermediate stops and
// another 2^i to its interchange, including the first return to Central.
export const circuitAnswers = 4 * (2 ** hubs.length - 1);

export function walks(links: readonly Link[], start: string): Query {
  const from = v('from'), to = v('to'), path = v('path'), via = v('via'), rest = v('rest');
  const relations = new Map<string, Relation>([
    ['edge', { params: ['from', 'to'], rows: links }],
    ['walk', {
      params: ['from', 'to', 'path'],
      body: either(
        both(call('edge', from, to), eq(path, list(to))),
        fresh(['via', 'rest'], call('edge', from, via), eq(path, pair(via, rest)), call('walk', via, to, rest))),
    }],
  ]);
  return { names: ['destination', 'stops'], relations, body: call('walk', start, v('destination'), v('stops')) };
}
