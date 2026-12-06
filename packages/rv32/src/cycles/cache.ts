// cache.ts — one set-associative cache of the P4 cycle model. Ported unchanged (types added) from gb-riscv32
// costmodel/cache.js (GBRV-003). Lines are identified by their line number (address >>> log2(line)). Replacement:
// "lru" (true LRU by access time), "fifo" (by fill time), "plru" (tree pseudo-LRU, ways a power of two) or "random"
// (a fixed-seed generator, so runs stay repeatable).
export interface CacheGeometry {
  size: number;
  ways: number;
  line: number;
  policy?: string;
  seed?: number;
}

export class Cache {
  declare name: string;
  declare size: number;
  declare ways: number;
  declare line: number;
  declare shift: number;
  declare sets: number;
  declare policy: string;
  declare tags: Int32Array;
  declare stamp: Float64Array;
  declare dirty: Uint8Array;
  declare plru: Uint8Array;
  declare clock: number;
  declare seed: number;
  declare hits: number;
  declare misses: number;
  declare dirtyEvictions: number;
  /** after a miss: the dirty line evicted, or -1 */
  declare victim: number;

  constructor(name: string, { size, ways, line, policy = 'lru', seed = 12345 }: CacheGeometry) {
    if (size % (ways * line)) throw new Error(`${name}: size ${size} is not a multiple of ways x line`);
    this.name = name;
    this.size = size;
    this.ways = ways;
    this.line = line;
    this.shift = Math.log2(line) | 0;
    this.sets = size / (ways * line);
    if (this.sets & (this.sets - 1)) throw new Error(`${name}: ${this.sets} sets is not a power of two`);
    this.policy = policy;
    this.tags = new Int32Array(this.sets * ways).fill(-1);
    this.stamp = new Float64Array(this.sets * ways);
    this.dirty = new Uint8Array(this.sets * ways);
    this.plru = new Uint8Array(this.sets * ways); // tree bits per set (ways - 1 used)
    this.clock = 0;
    this.seed = seed >>> 0 || 1;
    this.hits = 0;
    this.misses = 0;
    this.dirtyEvictions = 0;
    this.victim = -1;
  }
  reset(): void {
    this.tags.fill(-1);
    this.stamp.fill(0);
    this.dirty.fill(0);
    this.plru.fill(0);
    this.clock = 0;
    this.hits = this.misses = this.dirtyEvictions = 0;
  }
  private touch(set: number, base: number, w: number, fill: boolean): void {
    if (this.policy === 'lru' || (this.policy === 'fifo' && fill)) this.stamp[base + w] = ++this.clock;
    else if (this.policy === 'plru') {
      // walk from the root to leaf w, pointing every node away from w
      let node = 0, lo = 0, hi = this.ways;
      const t = this.plru, tb = set * this.ways;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (w < mid) { t[tb + node] = 1; node = 2 * node + 1; hi = mid; }
        else { t[tb + node] = 0; node = 2 * node + 2; lo = mid; }
      }
    }
  }
  private pickVictim(set: number, base: number): number {
    const ways = this.ways;
    for (let w = 0; w < ways; w++) if (this.tags[base + w] === -1) return w;
    if (this.policy === 'random') {
      let x = this.seed;
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      this.seed = x >>> 0;
      return this.seed % ways;
    }
    if (this.policy === 'plru') {
      let node = 0, lo = 0, hi = ways;
      const t = this.plru, tb = set * ways;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (t[tb + node]) { node = 2 * node + 2; lo = mid; } else { node = 2 * node + 1; hi = mid; }
      }
      return lo;
    }
    let v = 0, best = this.stamp[base]!;
    for (let w = 1; w < ways; w++) if (this.stamp[base + w]! < best) { best = this.stamp[base + w]!; v = w; }
    return v;
  }
  /** Look up line number `ln`; on a miss, fill it. Returns true on a hit. `write` marks the line dirty. */
  access(ln: number, write: boolean): boolean {
    const set = ln & (this.sets - 1), base = set * this.ways, tags = this.tags;
    for (let w = 0; w < this.ways; w++) {
      if (tags[base + w] === ln) {
        this.touch(set, base, w, false);
        if (write) this.dirty[base + w] = 1;
        this.hits++;
        return true;
      }
    }
    const v = this.pickVictim(set, base);
    this.victim = tags[base + v] !== -1 && this.dirty[base + v] ? tags[base + v]! : -1;
    if (this.victim !== -1) this.dirtyEvictions++;
    tags[base + v] = ln;
    this.dirty[base + v] = write ? 1 : 0;
    this.touch(set, base, v, true);
    this.misses++;
    return false;
  }
  /** Is `ln` present (no state change)? */
  probe(ln: number): boolean {
    const base = (ln & (this.sets - 1)) * this.ways;
    for (let w = 0; w < this.ways; w++) if (this.tags[base + w] === ln) return true;
    return false;
  }
}
