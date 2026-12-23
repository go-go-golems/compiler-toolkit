import type { Worker } from './authority.ts';

/** Each membership update and each park consult the same placement rule. */
export class Scheduler {
  private readonly live: Set<string>;
  private readonly workers = new Map<string, string>();
  constructor(nodes: Iterable<string>) {
    this.live = new Set(nodes);
  }
  destination(preferred: string): string {
    if (this.live.has(preferred)) return preferred;
    return this.live.values().next().value ?? preferred;
  }
  arrive({ node, worker }: Worker) {
    this.live.add(node);
    this.workers.set(node, worker);
  }
  accepts({ node, worker }: Worker) {
    return this.live.has(node) && (!this.workers.has(node) || this.workers.get(node) === worker);
  }
  depart(owner: Worker) {
    if (!this.accepts(owner)) return false;
    this.workers.delete(owner.node);
    return this.live.delete(owner.node);
  }
  has(node: string) { return this.live.has(node); }
  get size() { return this.live.size; }
}
