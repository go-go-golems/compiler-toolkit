import type { Binding, Path } from './matrix.ts';
import type { Graph } from './decision.ts';
import type { Tag, Value } from './types.ts';

export type Bindings = Readonly<Record<string, Value>>;
export type Handlers<T> = Readonly<Record<string, (bindings: Bindings) => T>>;
export interface Work {
  tests: number;
  projections: number;
  guards: number;
}

export type Result<T> = { work: Work } & (
  | { matched: false }
  | { matched: true; clause: string; bindings: Bindings; value: T }
);

function call<T>(handlers: Handlers<T>, id: string, args: Bindings): T {
  if (!Object.hasOwn(handlers, id)) throw Error('missing callback ' + id);
  return handlers[id](args);
}

export class Program {
  readonly graph: Graph;
  #jumps: (Map<Tag, number> | undefined)[];

  constructor(graph: Graph) {
    this.graph = graph;
    this.#jumps = graph.nodes.map(n => n.kind === 'switch' ? new Map(n.arms) : undefined);
  }

  run<T>(subjects: readonly Value[], actions: Handlers<T>, guards: Handlers<boolean> = {}): Result<T> {
    if (subjects.length !== this.graph.subjects) throw Error('wrong subject count');
    const work = { tests: 0, projections: 0, guards: 0 };
    function read(path: Path) {
      let v = subjects[path[0]];
      for (let i = 1; i < path.length; i++) {
        if (typeof v !== 'object') throw Error('invalid field projection');
        v = v.fields[path[i]];
        work.projections++;
      }
      return v;
    }
    function bind(entries: readonly Binding[]): Bindings {
      return Object.freeze(Object.fromEntries(entries.map(b => [b.name, read(b.path)])));
    }

    let pc = this.graph.entry;
    let accepted: Bindings | undefined;
    for (;;) {
      const node = this.graph.nodes[pc];
      switch (node.kind) {
        case 'switch': {
          const v = read(node.path);
          const tag = typeof v === 'object' ? v.tag : v;
          const target = this.#jumps[pc]!.get(tag) ?? node.fallback;
          if (target === undefined) throw Error('subject outside declared type');
          work.tests++;
          pc = target;
          break;
        }
        case 'guard': {
          const args = bind(node.bindings);
          work.guards++;
          if (call(guards, node.predicate, args)) {
            accepted = args;
            pc = node.yes;
          } else pc = node.no;
          break;
        }
        case 'accept': {
          const bindings = accepted ?? bind(node.bindings);
          return { matched: true, clause: node.clause, bindings, value: call(actions, node.clause, bindings), work };
        }
        case 'fail': return { matched: false, work };
      }
    }
  }
}
