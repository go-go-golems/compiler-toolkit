/** A symbol is one complete token, including when its spelling is empty. */
export type Regex =
  | { kind: 'empty' | 'epsilon' }
  | { kind: 'lit'; token: string }
  | { kind: 'alt' | 'seq'; left: Regex; right: Regex }
  | { kind: 'star'; body: Regex };

export const empty: Regex = { kind: 'empty' };
export const epsilon: Regex = { kind: 'epsilon' };
export const lit = (token: string): Regex => ({ kind: 'lit', token });
export const alt = (left: Regex, right: Regex): Regex => ({ kind: 'alt', left, right });
export const seq = (left: Regex, right: Regex): Regex => ({ kind: 'seq', left, right });
export const star = (body: Regex): Regex => ({ kind: 'star', body });

interface State {
  origin: string;
  eps: number[];
  edges: Map<string, number[]>;
}
export interface Nfa {
  start: number;
  final: number;
  states: State[];
}

/** Each occurrence gets its own entry/exit, even when the source shares subtrees. */
function fragments() {
  const states: State[] = [];
  const state = (origin: string) => states.push({ origin, eps: [], edges: new Map() }) - 1;
  function build(r: Regex, path: string): [number, number] {
    if (r.kind === 'seq') {
      const [a, b] = build(r.left, path + '.left');
      const [c, d] = build(r.right, path + '.right');
      states[b].eps.push(c);
      return [a, d];
    }
    const start = state(path), end = state(path);
    switch (r.kind) {
      case 'empty': break;
      case 'epsilon': states[start].eps.push(end); break;
      case 'lit': states[start].edges.set(r.token, [end]); break;
      case 'alt':
        for (const key of ['left', 'right'] as const) {
          const [a, b] = build(r[key], path + '.' + key);
          states[start].eps.push(a);
          states[b].eps.push(end);
        }
        break;
      case 'star': {
        const [a, b] = build(r.body, path + '.body');
        states[start].eps.push(a, end);
        states[b].eps.push(a, end);
      }
    }
    return [start, end];
  }
  return { states, state, build };
}

export function thompson(re: Regex): Nfa {
  const { states, build } = fragments();
  const [start, final] = build(re, 'root');
  return { start, final, states };
}

/** A common final represents union membership. The per-rule exits retain priority. */
export function alternatives(rules: readonly Regex[]) {
  const { states, state, build } = fragments();
  const start = state('entry'), final = state('exit');
  const exits = rules.map((re,i) => {
    const [entry,exit] = build(re, 'rule.'+i);
    states[start].eps.push(entry);
    states[exit].eps.push(final);
    return exit;
  });
  return { states, start, final, exits };
}
