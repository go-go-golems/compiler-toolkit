// A handle is the index of the node that initially formed a singleton class. Node records
// and explanations retain these handles even when the current representative changes.
export type Id = number;
export type Op = 'param' | 'const' | 'add' | 'mul' | 'twice' | 'shift';
export type Node = { op: Op; args: Id[]; payload?: number };
export type Weight = (node: Readonly<Pick<Node, 'op' | 'payload'>>) => number;

export function weightOf(node: Pick<Node, 'op' | 'payload'>, weight: Weight) {
  const cost = weight(node);
  if (!Number.isSafeInteger(cost) || cost <= 0) throw new Error('expected a positive integer node weight');
  return cost;
}

export type Merge = { left: Id; right: Id; reason: string };
export type Classes = Map<Id, Node[]>;

export const key = (n: Node) => JSON.stringify([n.op, n.payload, ...n.args]);

export class EGraph {
  readonly nodes: Node[] = [];
  readonly merges: Merge[] = [];
  readonly #parent: Id[] = [];
  // Maps a canonical operator tuple to one original node with that signature.
  readonly #memo = new Map<string, Id>();

  find(id: Id): Id {
    const p = this.#parent;
    while (id !== p[id]) {
      p[id] = p[p[id]];
      id = p[id];
    }
    return id;
  }

  #canonical(n: Node): Node {
    return { ...n, args: n.args.map(id => this.find(id)) };
  }

  /** Intern while clean. Finish adding RHS terms before unioning any matched roots. */
  add(n: Node): Id {
    const node = this.#canonical(n);
    const k = key(node);
    const known = this.#memo.get(k);
    if (known !== undefined) return this.find(known);
    const id = this.nodes.length;
    this.nodes.push(node);
    this.#parent.push(id);
    this.#memo.set(k, id);
    return id;
  }

  union(left: Id, right: Id, reason: string): boolean {
    const a = this.find(left), b = this.find(right);
    if (a === b) return false;
    this.#parent[Math.max(a, b)] = Math.min(a, b);
    this.merges.push({ left, right, reason });
    return true;
  }

  /** A merge late in a scan can invalidate a key seen earlier, so repeat until no merge. */
  rebuild(): Classes {
    let changed: boolean;
    do {
      this.#memo.clear();
      changed = false;
      for (const [id, node] of this.nodes.entries()) {
        const k = key(this.#canonical(node));
        const old = this.#memo.get(k);
        if (old === undefined) this.#memo.set(k, id);
        else if (this.union(old, id, 'congruence')) changed = true;
      }
    } while (changed);

    const classes: Classes = new Map();
    for (const id of this.#memo.values()) {
      const owner = this.find(id);
      if (!classes.has(owner)) classes.set(owner, []);
      classes.get(owner)!.push(this.#canonical(this.nodes[id]));
    }
    return classes;
  }
}
