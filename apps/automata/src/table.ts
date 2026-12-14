import { tk } from '@go-go-golems/compiler-toolkit';
import type { Nfa } from './regex.ts';

export interface Dfa {
  alphabet: readonly string[];
  start: number;
  accept: boolean[];
  next: number[][];
}

export function determinize(nfa: Nfa, alphabet: readonly string[]) {
  const known = new Set(alphabet);
  if (known.size !== alphabet.length) throw new Error('duplicate symbol');
  for (const s of nfa.states) for (const a of s.edges.keys())
    if (!known.has(a)) throw new Error('literal outside alphabet at ' + s.origin);
  const subsets: number[][] = [];
  const ids = new Map<string, number>();
  function intern(seed: number[]) {
    // Iteration over a Set visits additions, and cannot follow an epsilon cycle twice.
    const seen = new Set(seed);
    for (const q of seen) for (const p of nfa.states[q].eps) seen.add(p);
    const members = [...seen].sort((a,b) => a-b);
    const key = members.join(',');
    let id = ids.get(key);
    if (id === undefined) {
      id = subsets.length;
      ids.set(key, id);
      subsets.push(members);
    }
    return id;
  }
  const start = intern([nfa.start]);
  const next: number[][] = [];
  for (const row of subsets)
    next.push(alphabet.map(a => intern(row.flatMap(q => nfa.states[q].edges.get(a) ?? []))));
  return { alphabet, start, next, accept: subsets.map(s => s.includes(nfa.final)), subsets };
}

export function minimize(dfa: Dfa, outputs?: readonly number[]) {
  const graph = tk.view.graph({
    nodes: dfa.next.map((_, i) => i), entry: dfa.start, succ: i => dfa.next[i],
  });
  const reachable = tk.std.depthFirst(graph).rpo;
  // A scanner must preserve the selected rule as well as acceptance.
  const initial = new Map<string, number[]>();
  for (const q of reachable) {
    const key = String(dfa.accept[q]) + ',' + (outputs?.[q] ?? '');
    if (!initial.has(key)) initial.set(key, []);
    initial.get(key)!.push(q);
  }
  let groups = [...initial.values()];
  for (;;) {
    const owner: number[] = [];
    groups.forEach((group, i) => group.forEach(q => { owner[q] = i; }));
    const row = (q: number) => dfa.next[q].map(p => owner[p]);
    const refined = groups.flatMap(group => {
      const parts = new Map<string, number[]>();
      for (const q of group) {
        const signature = row(q).join(',');
        if (!parts.has(signature)) parts.set(signature, []);
        parts.get(signature)!.push(q);
      }
      return [...parts.values()];
    });
    if (refined.length === groups.length) return {
      alphabet: dfa.alphabet, start: owner[dfa.start], groups,
      next: groups.map(([q]) => row(q)), accept: groups.map(([q]) => dfa.accept[q]),
    };
    groups = refined;
  }
}

function columns(dfa: Dfa) {
  const index = new Map(dfa.alphabet.map((token,i) => [token,i]));
  return (token: string) => {
    const col = index.get(token);
    if (col === undefined) throw new Error('symbol outside alphabet: ' + token);
    return col;
  };
}

/** A recognizer captures only the executable table and symbol index. */
export function recognizer(dfa: Dfa) {
  const { start, next, accept } = dfa;
  const column = columns(dfa);
  return (word: Iterable<string>) => {
    let state = start;
    for (const symbol of word) state = next[state][column(symbol)];
    return accept[state];
  };
}

/** Breadth-first product search. The empty witness [] differs from equivalence (null). */
export function distinguish(left: Dfa, right: Dfa): string[] | null {
  if (left.alphabet.length !== right.alphabet.length) throw new Error('different alphabets');
  const cols = left.alphabet.map(columns(right));
  const queue = [{ l: left.start, r: right.start, parent: -1, column: -1 }];
  const seen = new Set([left.start + ',' + right.start]);
  for (let i = 0; i < queue.length; i++) {
    const { l, r } = queue[i];
    if (left.accept[l] !== right.accept[r]) {
      const path: string[] = [];
      for (let j = i; queue[j].parent >= 0; j = queue[j].parent)
        path.push(left.alphabet[queue[j].column]);
      return path.reverse();
    }
    cols.forEach((column, c) => {
      const a = left.next[l][c], b = right.next[r][column];
      const key = a + ',' + b;
      if (seen.has(key)) return;
      seen.add(key);
      queue.push({ l: a, r: b, parent: i, column: c });
    });
  }
  return null;
}
