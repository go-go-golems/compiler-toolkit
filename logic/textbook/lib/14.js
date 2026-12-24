// lib/14.js: storage for Engine D (chapter 12) and its joins (chapter 13): sorted rows, B-tree, hash table, dense trie, equivalence relation,
// index selection, and a simulated machine with several threads. Lines ending in //# count and record (see lib/14.md).
const Storage = (() => {
const { Relation, Growing, Problem, build, varsIn } = Datalog, { before, indexJoin } = Joins;

/* ------------------------------------------------------------------ the cost model */
// A word holds one number (4 bytes); a cache line has 16 words. An operation pays 1 for every different line that it touches; nothing is
// remembered from one operation to the next. compares: rows compared with a search. moved: rows shifted to make room.
const WORDS = 16, cost = { lines: 0, compares: 0, nodes: 0, moved: 0 };
const reset = () => { for (const k in cost) cost[k] = 0; };
let tap = null;                        // { lines, compared } while touches() listens
const operation = () => { const seen = new Set(); return (line) => { if (!seen.has(line)) { seen.add(line); cost.lines++; if (tap) tap.lines.push(line); } }; };
const words = (look, base, from, n) => { for (let l = from >> 4; l <= (from + Math.max(1, n) - 1) >> 4; l++) look(base + l); };   // the lines of n words that begin at word `from`
function measure(run) { reset(); const result = run(); return { result, ...cost }; }
// The same in detail, for printed counts: the lines in the order of their first use, and the positions that place() compared. Line numbers: SortedRows from 0;
// a BTree node: node.id + n for its rows, node.id + 512 + n for its children; other structures use numbers of their own.
function touches(run) { tap = { lines: [], compared: [] }; try { const m = measure(run); return { ...m, ...tap, count: m.lines }; } finally { tap = null; } }
// now(line): a touch by the operation that runs at this moment. eye(i): position i is being compared; set just before place(), which clears it.
let now = operation(), eye = null, ids = 0; const start = () => { now = operation(); };
const newId = () => ++ids * 1024;      // room for the line numbers of one node

/* ------------------------------------------------------------------ rows in sorted order */
//@region st_place
function compare(row, prefix) {        // -1: before all rows that begin with prefix
  for (let c = 0; c < prefix.length; c++)
    if (row[c] !== prefix[c]) return before(row[c], prefix[c]) ? -1 : 1;
  return 0;                            // the row begins with prefix
}

function place(rows, prefix) {         // position of the first row not before prefix
  let low = 0, high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    cost.compares++; if (tap) tap.compared.push(middle); if (eye) eye(middle);          //#
    if (compare(rows[middle], prefix) < 0) low = middle + 1; else high = middle;
  }
  eye = null;                                                                          //#
  return low;
}
//@end

//@region st_sorted
class SortedRows {                     // all rows in one array, in order
  constructor() { this.rows = []; }
  get size() { return this.rows.length; }
  insert(row) {                        // true if the row was not there yet
    start(); this.visit();                                                             //#
    const i = place(this.rows, row);
    if (i < this.size && compare(this.rows[i], row) === 0) return false;
    this.pay(i, row);                                                                  //#
    this.rows.splice(i, 0, row);       // every later row moves by one place
    return true;
  }
  *range(prefix) {                     // the rows that begin with prefix, in order
    start(); this.visit(); const mine = now;                                           //#
    for (let i = place(this.rows, prefix); i < this.size; i++) {
      this.see(i);                                                                     //#
      if (compare(this.rows[i], prefix) !== 0) return;
      yield this.rows[i];
      now = mine;                                                                      //#
    }
  }
  visit() { eye = (i) => this.see(i); }                                                //#
  see(i) { const k = this.rows[i].length; words(now, 0, i * k, k); }                   //#
  pay(i, row) { cost.moved += this.size - i; words(now, 0, i * row.length, (this.size - i + 1) * row.length); }    //#
}
//@end
Object.assign(SortedRows.prototype, {
  has(row) { start(); this.visit(); const i = place(this.rows, row); return i < this.size && compare(this.rows[i], row) === 0; },
  from(prefix, past) { start(); this.visit(); let i = place(this.rows, prefix); while (past && i < this.size && compare(this.rows[i], prefix) === 0) i++; return this.rows[i]; },
  absorb(other) {                      // another sorted structure merged in one pass, as at the end of a round: pays for reading both and for writing the result
    const a = this.rows, b = [...other.range([])], out = []; let i = 0, j = 0; start(); if (a.length) words(now, 0, 0, a.length * a[0].length);
    while (i < a.length || j < b.length) { const c = i === a.length ? 1 : j === b.length ? -1 : (cost.compares++, compare(a[i], b[j])); if (c === 0) j++; out.push(c <= 0 ? a[i++] : b[j++]); }
    this.rows = out; if (out.length) words(now, 1e6, 0, out.length * out[0].length);
  },
  lines() { return this.size ? Math.ceil(this.size * this.rows[0].length / WORDS) : 0; },
});

/* ------------------------------------------------------------------ B-tree */
//@region st_btree
class Node {
  constructor(rows = [], children = null) {
    this.rows = rows;                  // in order
    this.children = children;          // one more than rows; null in a leaf
    this.version = 0;                  // for Section 14.9
    this.id = newId();                                                                 //#
  }
}

class BTree {                          // sorted rows, a few in every node
  constructor(capacity = 15) {         // an odd number: a full node has a middle row
    this.capacity = capacity;
    this.root = new Node();
    this.size = 0;
  }
  full(node) { return node.rows.length === this.capacity; }

  insert(row) {                        // true if the row was not there yet
    start();                                                                           //#
    if (this.full(this.root)) this.grow();
    let node = this.root;
    for (;;) {
      this.visit(node);                                                                //#
      const i = place(node.rows, row);
      if (i < node.rows.length && compare(node.rows[i], row) === 0) return false;
      if (!node.children) {            // a leaf: here is the place
        node.rows.splice(i, 0, row);
        this.size++;
        return true;
      }
      this.down(node, i);                                                              //#
      const child = node.children[i];
      if (this.full(child)) this.split(node, i);      // then look at node once more
      else node = child;
    }
  }
  split(above, i) {                    // the full child i becomes two nodes
    const child = above.children[i], half = this.capacity >> 1;
    const right = new Node(child.rows.splice(half + 1));
    if (child.children) right.children = child.children.splice(half + 1);
    above.rows.splice(i, 0, child.rows.pop());        // the middle row moves up
    above.children.splice(i + 1, 0, right);
    this.splits++; for (const n of [above, child, right]) { now(n.id); if (n.children) now(n.id + 512); } //#
  }
  grow() {                             // the only way in which the tree gets higher
    this.root = new Node([], [this.root]);
    this.split(this.root, 0);
  }
  *range(prefix, node = this.root) {   // the rows that begin with prefix, in order
    if (node === this.root) start(); const mine = now; this.visit(node);               //#
    for (let i = place(node.rows, prefix); ; i++) {
      if (node.children) this.down(node, i);                                           //#
      if (node.children) yield* this.range(prefix, node.children[i]);
      if (i === node.rows.length || compare(node.rows[i], prefix) !== 0) return;
      yield node.rows[i];
      now = mine;                                                                      //#
    }
  }
  visit(node) { cost.nodes++; now(node.id); const k = node.rows.length ? node.rows[0].length : 1; eye = (i) => words(now, node.id, 2 + i * k, k); } //#
  down(node, i) { now(node.id + 512 + (i >> 3)); }                                     //#
}
//@end
Object.assign(BTree.prototype, {
  splits: 0,                           // counted in split
  has(row) { start(); for (let node = this.root; ;) { this.visit(node); const i = place(node.rows, row); if (i < node.rows.length && compare(node.rows[i], row) === 0) return true; if (!node.children) return false; this.down(node, i); node = node.children[i]; } },
  from(prefix, past) { start(); let best; for (let node = this.root; ;) { this.visit(node); let i = place(node.rows, prefix); while (past && i < node.rows.length && compare(node.rows[i], prefix) === 0) i++; if (i < node.rows.length) best = node.rows[i]; if (!node.children) return best; this.down(node, i); node = node.children[i]; } },
  nodes() { const all = []; const walk = (n, d) => { all.push({ node: n, depth: d }); (n.children || []).forEach((c) => walk(c, d + 1)); }; walk(this.root, 0); return all; },
  height() { let h = 1; for (let n = this.root; n.children; n = n.children[0]) h++; return h; },
  lines() { const k = this.size ? this.root.rows[0]?.length ?? 1 : 1, r = Math.ceil((2 + this.capacity * k) / WORDS), c = Math.ceil((this.capacity + 1) * 2 / WORDS); return this.nodes().reduce((n, { node }) => n + r + (node.children ? c : 0), 0); },
  bad() {                              // what is wrong with the tree, for tests; '' if nothing is
    let last = null, n = 0, deep = new Set(); const out = [];
    const walk = (node, d) => { if (node.version % 2) out.push('a node is still locked'); if (node.rows.length > this.capacity) out.push('a node is too full'); if (node.children && node.children.length !== node.rows.length + 1) out.push('children do not match rows'); if (!node.children) deep.add(d); for (let i = 0; i <= node.rows.length; i++) { if (node.children) walk(node.children[i], d + 1); if (i < node.rows.length) { if (last && compare(last, node.rows[i]) >= 0) out.push('not in order'); last = node.rows[i]; n++; } } }; walk(this.root, 0);
    if (deep.size > 1) out.push('leaves at different depths'); if (n !== this.size) out.push(`size ${this.size}, but ${n} rows`); return out.join('; ');
  },
});
const capacityFor = (arity) => { const n = Math.floor((2 * WORDS - 2) / Math.max(1, arity)); return Math.max(3, n % 2 ? n : n - 1); };   // as many rows as fit into two lines beside two words for count and version: 15 pairs

/* ------------------------------------------------------------------ dense trie */
//@region st_trie
class DenseTrie {                      // rows of small numbers
  constructor(arity) { this.arity = arity; this.top = []; this.size = 0; }

  bits(row, make) {                    // the bits for the last column of this row
    let table = this.top;              // one table for each earlier column
    for (let c = 0; c < this.arity - 1; c++) {
      if (!table[row[c]] && !make) return null;
      table = table[row[c]] ||= [];
    }
    return table;                      // 32 bits in each word
  }
  has(row) {
    const v = row[this.arity - 1], bits = this.bits(row, false);
    this.pay(row, bits);                                                               //#
    return bits !== null && ((bits[v >> 5] >> (v & 31)) & 1) === 1;
  }
  insert(row) {                        // true if the row was not there yet
    this.check(row);                                                                   //#
    if (this.has(row)) return false;
    const v = row[this.arity - 1], bits = this.bits(row, true);
    bits[v >> 5] |= 1 << (v & 31);     // set the bit of v
    this.size++;
    return true;
  }
  pay(row, bits) { const look = operation(); let table = this.top; for (let c = 0; c < this.arity - 1; c++) { if (!table) return; look(this.idOf(table) + (row[c] >> 3)); table = table[row[c]]; } if (bits) look(this.idOf(bits) + (row[this.arity - 1] >> 9)); } //#
  check(row) { row.forEach((v, c) => { if (!Number.isInteger(v) || v < 0 || v > 65535) throw new Problem(`a dense trie holds small whole numbers, not ${v}: use Storage.encode first`); this.max[c] = Math.max(this.max[c] ?? 0, v); }); } //#
}
//@end
Object.defineProperty(DenseTrie.prototype, 'max', { get() { return this._max ||= []; } });
Object.assign(DenseTrie.prototype, {
  idOf(table) { this._ids ||= new Map(); let id = this._ids.get(table); if (!id) this._ids.set(table, id = newId() * 64); return id; },
  *range(prefix) {
    const look = operation(), k = this.arity;
    if (prefix.length === k) { if (this.has(prefix)) yield prefix; return; }
    const walk = function* (trie, table, row) {
      const c = row.length; if (!table) return;
      if (c < prefix.length) { look(trie.idOf(table) + (prefix[c] >> 3)); yield* walk(trie, table[prefix[c]], [...row, prefix[c]]); return; }
      if (c === k - 1) { for (let w = 0; w < table.length; w++) { if (w % WORDS === 0) look(trie.idOf(table) + (w >> 4)); for (let b = 0, word = table[w] || 0; word && b < 32; b++) if ((word >> b) & 1) yield [...row, w * 32 + b]; } return; }
      for (let v = 0; v < table.length; v++) { if (v % 8 === 0) look(trie.idOf(table) + (v >> 3)); if (table[v]) yield* walk(trie, table[v], [...row, v]); }
    };
    yield* walk(this, this.top, []);
  },
  from(prefix, past) {                 // the first row not before prefix (past: behind all rows that begin with it)
    const k = this.arity, look = operation(), last = prefix.length - 1;
    const next = (table, c, row, tight) => {
      if (!table) return; let v = tight && c <= last ? prefix[c] : 0; const on = tight && c <= last;
      if (on && c === last && past) v++;
      if (c === k - 1) { for (let w = v >> 5; w < table.length; w++) { look(this.idOf(table) + (w >> 4)); const word = (table[w] || 0) & (w === v >> 5 ? -1 << (v & 31) : -1); if (word) return [...row, w * 32 + Math.clz32(word & -word) * -1 + 31]; } return; }
      for (let u = v; u < table.length; u++) { look(this.idOf(table) + (u >> 3)); if (!table[u]) continue; const r = next(table[u], c + 1, [...row, u], on && u === v && !(c === last && past)); if (r) return r; }
    };
    return next(this.top, 0, [], true);
  },
  lines() { const k = this.arity; let n = 0; const walk = (t, c) => { n += Math.ceil(((this.max[c] ?? 0) + 1) / (c === k - 1 ? 512 : 8)); if (c < k - 1) for (const x of t) if (x) walk(x, c + 1); }; if (this.size) walk(this.top, 0); return n; },
});

/* ------------------------------------------------------------------ a relation in one or more orders */
const Structures = { 'sorted array': () => new SortedRows(), 'B-tree': (arity) => new BTree(capacityFor(arity)), 'dense trie': (arity) => arity ? new DenseTrie(arity) : new SortedRows() };
//@region st_ordered
const arrange = (row, order) => order.map((c) => row[c]);     // columns in this order
const asWritten = (arity) => Array.from({ length: arity }, (_, c) => c);

class Ordered extends Relation {       // the same rows in one or more orders
  constructor(arity, make, orders = []) {      // make(arity): an empty structure
    super(arity);
    this.make = make;
    this.copies = [];
    for (const order of orders.length ? orders : [asWritten(arity)]) this.keep(order);
  }
  keep(order) {                        // one more copy, sorted in this order
    const copy = { order, rows: this.make(this.arity) };
    for (const row of this.copies.length ? this : []) copy.rows.insert(arrange(row, order));
    this.copies.push(copy);
    return copy;
  }
  add(row) {
    const [first, ...others] = this.copies;
    if (!first.rows.insert(arrange(row, first.order))) return false;
    for (const { order, rows } of others) rows.insert(arrange(row, order));
    return true;
  }
  *find(columns, values) {             // the rows with these values in these columns
    Joins.count.lookups++;                                                             //#
    const k = columns.length, all = asWritten(this.arity);
    const { order, rows } =
      this.copies.find((copy) => copy.order.slice(0, k).every((c) => columns.includes(c)))
      || this.keep([...columns, ...all.filter((c) => !columns.includes(c))]);
    const prefix = order.slice(0, k).map((c) => values[columns.indexOf(c)]);
    for (const row of rows.range(prefix)) yield all.map((c) => row[order.indexOf(c)]);
  }
}
//@end
Object.defineProperty(Ordered.prototype, 'size', { get() { return this.copies[0].rows.size; } });
Object.defineProperty(Ordered.prototype, 'orders', { get() { return this.copies.map((c) => c.order); } });
Object.assign(Ordered.prototype, {
  has(row) { const { order, rows } = this.copies[0]; return rows.has(arrange(row, order)); },
  empty() { return new Ordered(this.arity, this.make, this.orders); },
  *[Symbol.iterator]() { const { order, rows } = this.copies[0], back = asWritten(this.arity).map((c) => order.indexOf(c)); for (const row of rows.range([])) yield back.map((c) => row[c]); },
  lines() { return this.copies.reduce((n, c) => n + c.rows.lines(), 0); },
  absorb(delta) { for (const copy of this.copies) { const other = delta.copies?.find((c) => c.order.join() === copy.order.join()); if (copy.rows.absorb && other) copy.rows.absorb(other.rows); else for (const row of delta) copy.rows.insert(arrange(row, copy.order)); } },
  // a trie iterator (§13.8) over the rows in this order of the columns
  cursor(order) { const copy = this.copies.find((c) => c.order.join() === order.join()) || this.keep(order); return new Cursor(copy.rows); },
});

/* ------------------------------------------------------------------ hash tables of row numbers */
const mix = (values) => { let h = 7; for (const v of values) { h = Math.imul(h ^ (typeof v === 'number' ? v : [...String(v)].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 5)), 0x9e3779b1); h ^= h >>> 15; } return h >>> 0; };
class Hashed extends Relation {        // rows in the order of arrival; one table of row numbers for all columns, and one for every search
  constructor(arity) { super(arity); this.list = []; this.id = newId() * 64; this.tables = new Map(); this.table(asWritten(arity)); }
  table(columns) {
    const name = columns.join(); if (this.tables.has(name)) return this.tables.get(name);
    const t = { columns, slots: new Array(16), used: 0, next: [], id: newId() * 4096 }; this.tables.set(name, t); this.list.forEach((_, n) => this.file(t, n)); return t;
  }
  slot(t, values, look) {              // the slot that holds the newest row with these values, or a free one
    let s = mix(values) % t.slots.length;
    for (; ; s = (s + 1) % t.slots.length) { if (look) look(t.id + (s >> 4)); const n = t.slots[s]; if (n === undefined) return s; if (look) this.see(n, look); cost.compares += look ? 1 : 0; if (t.columns.every((c, i) => this.list[n][c] === values[i])) return s; }
  }
  get width() { return this.arity + this.tables.size - 1; }          // a row is stored with one link for each search: the next row with the same values
  see(n, look) { words(look, this.id, n * this.width, this.width); }
  file(t, n, look) {
    const values = t.columns.map((c) => this.list[n][c]), s = this.slot(t, values, look); if (t.slots[s] === undefined) t.used++; t.next[n] = t.slots[s]; t.slots[s] = n;
    if (t.used * 2 > t.slots.length) { const old = [...t.slots]; t.slots = new Array(old.length * 2); for (const m of old) if (m !== undefined) t.slots[this.slot(t, t.columns.map((c) => this.list[m][c]))] = m; }
  }
  get size() { return this.list.length; }
  has(row) { const t = this.tables.values().next().value; return t.slots[this.slot(t, row, operation())] !== undefined; }
  add(row) { const t = this.tables.values().next().value, look = operation(); if (t.slots[this.slot(t, row, look)] !== undefined) return false; this.list.push(row); this.see(this.list.length - 1, look); for (const x of this.tables.values()) this.file(x, this.list.length - 1, look); return true; }
  empty() { const h = new Hashed(this.arity); for (const t of this.tables.values()) h.table(t.columns); return h; }
  *find(columns, values) { Joins.count.lookups++; const t = this.table(columns), look = operation(); for (let n = t.slots[this.slot(t, values, look)]; n !== undefined; n = t.next[n]) { this.see(n, look); yield this.list[n]; } }
  *[Symbol.iterator]() { const look = operation(); for (let n = 0; n < this.list.length; n++) { this.see(n, look); yield this.list[n]; } }
  lines() { let n = Math.ceil(this.list.length * this.width / WORDS); for (const t of this.tables.values()) n += Math.ceil(t.slots.length / WORDS); return n; }
}

/* ------------------------------------------------------------------ equivalence relations */
//@region st_union
class UnionFind {                      // §2.9, with both refinements: nothing is undone
  constructor() { this.parent = new Map(); this.members = new Map(); }
  find(x) {                            // the representative of x; x itself if x is new
    const up = this.parent.get(x);
    if (up === undefined || up === x) return x;
    const root = this.find(up);
    this.parent.set(x, root);          // shorten the way for the next time
    return root;
  }
  unite(x, y) {                        // false if they are in one class already
    let [a, b] = [this.enter(x), this.enter(y)];
    if (a === b) return false;
    if (this.members.get(a).length < this.members.get(b).length) [a, b] = [b, a];
    this.parent.set(b, a);             // the smaller class joins the larger one
    for (const x of this.members.get(b)) this.members.get(a).push(x);
    this.members.delete(b);
    return true;
  }
  enter(x) {
    if (!this.parent.has(x)) { this.parent.set(x, x); this.members.set(x, [x]); }
    return this.find(x);
  }
}
//@end
// A relation with two columns that contains, with every pair, all pairs that follow because "being the same" is reflexive, symmetric and
// transitive. Rows are not stored: only the classes are. empty() gives a relation *beside* this one: it takes the pairs of one round, and
// when it is first read it holds exactly the rows that are in neither the base nor were there before: all pairs that the unions bring.
class Equivalence extends Relation {
  constructor(base = null) { super(2); this.base = base; this.classes = new UnionFind(); this.view = null; }
  empty() { return new Equivalence(this.base ? this.base : this); }
  add([x, y]) { if (this.view) throw new Problem('this part of an equivalence relation has been read and cannot grow'); const c = this.classes, look = operation(); look(this.id(x)); look(this.id(y)); const fresh = !c.parent.has(x) || !c.parent.has(y); return c.unite(x, y) || fresh; }
  id(x) { return typeof x === 'number' ? 1e9 + (x >> 3) : 'cell ' + x; }                 // two words for each value: its parent, and its place among the members
  has([x, y]) { if (this.view) { const a = this.view.at.get(x), b = this.view.at.get(y); return !!a && !!b && a.group === b.group && (a !== b || a.fresh); } const c = this.classes, look = operation(); look(this.id(x)); look(this.id(y)); return c.parent.has(x) && c.parent.has(y) && c.find(x) === c.find(y); }
  // The view of a part beside a base: groups of parts. A part is a class of the base, or a value that the base does not know (fresh). New rows are the pairs of values from different parts of a group, and (x,x) for a fresh x.
  read() {
    if (!this.base || this.view) return this.view; const b = this.base.classes, u = new UnionFind(), at = new Map(), groups = new Map(); let size = 0;
    for (const list of this.classes.members.values()) for (const x of list) u.unite(b.find(list[0]), b.find(x));
    for (const [root, reps] of u.members) { const g = { parts: reps.map((r) => ({ fresh: !b.members.has(r), values: [...(b.members.get(r) || [r])] })) }; g.parts.forEach((p) => { p.group = g; p.values.forEach((x) => at.set(x, p)); }); const n = g.parts.reduce((s, p) => s + p.values.length, 0); size += n * n - g.parts.reduce((s, p) => s + (p.fresh ? 0 : p.values.length ** 2), 0); groups.set(root, g); }
    return this.view = { groups: [...groups.values()], at, size };
  }
  get size() { const v = this.read(); if (v) return v.size; let n = 0; for (const list of this.classes?.members.values() || []) n += list.length ** 2; return n; }
  *[Symbol.iterator]() { const v = this.read(); if (!v) { for (const list of this.classes.members.values()) for (const a of list) for (const b of list) yield [a, b]; return; } for (const { parts } of v.groups) for (const p of parts) for (const a of p.values) for (const q of parts) if (p !== q || p.fresh) for (const b of q.values) yield [a, b]; }
  *find(columns, values) {
    Joins.count.lookups++; if (columns.length === 2) { if (this.has(values[0] === undefined ? values : columns[0] === 0 ? values : [values[1], values[0]])) yield columns[0] === 0 ? values : [values[1], values[0]]; return; }
    const x = values[0], row = (y) => columns[0] === 0 ? [x, y] : [y, x], look = operation(), v = this.read(); look(this.id(x));
    if (!v) { if (this.classes.parent.has(x)) for (const y of this.classes.members.get(this.classes.find(x))) { look(this.id(y)); yield row(y); } return; }
    const p = v.at.get(x); if (p) for (const q of p.group.parts) if (p !== q || p.fresh) for (const y of q.values) { look(this.id(y)); yield row(y); }
  }
  absorb(delta) { const v = delta.read(); if (!v) { for (const list of delta.classes.members.values()) for (const x of list) this.classes.unite(list[0], x); return; } for (const { parts } of v.groups) for (const p of parts) for (const x of p.fresh ? p.values : [p.values[0]]) this.classes.unite(parts[0].values[0], x); }
  get values() { return this.classes.parent.size; }
  lines() { return Math.ceil(this.classes.parent.size * 2 / WORDS); }
}

/* ------------------------------------------------------------------ constants as numbers */
// The same program with a number for every constant, in the order of their first use; names[n] is the constant with number n.
function encode(program) {
  const p = typeof program === 'string' ? Datalog.program(program) : program, names = [], number = new Map(), of = (v) => { if (!number.has(v)) { number.set(v, names.length); names.push(v); } return number.get(v); };
  const facts = p.facts.map((f) => ({ ...f, row: f.row.map(of) })), goal = (g) => g.args ? { ...g, args: g.args.map((t) => t.var ? t : { value: of(t.value) }) } : g;
  return { ...p, facts, rules: p.rules.map((r) => ({ ...r, head: goal(r.head), body: r.body.map(goal) })), names, number };
}
const decode = (db, names) => new Map([...db].map(([name, rows]) => [name, [...rows].map((row) => row.map((v) => names[v]))]));

/* ------------------------------------------------------------------ plans, and the searches that they make */
//@region st_searches
const deltaFirst = (rule, version) =>       // the planner of §13.4, with sizes made up
  Joins.chooseOrder(rule.body, version.map((from) => from === 'delta' ? 1 : 1000));

function versionsOf(program) {              // [{ rule, version }], all that will be used
  return Datalog.components(program).flatMap(({ rels, rules }) => rules.flatMap((rule) =>
    [rule.body.map(() => 'all'), ...Datalog.versions(rule, rels)]
      .map((version) => ({ rule, version }))));
}

function searches(program, plan = deltaFirst) {     // relation -> [columns with values]
  const out = new Map([...program.arity.keys()].map((name) => [name, []]));
  for (const { rule, version } of versionsOf(program)) {
    const known = new Set();
    for (const goal of plan(rule, version).map((i) => rule.body[i])) {
      const columns = goal.args.map((_, c) => c)
        .filter((c) => !goal.args[c].var || known.has(goal.args[c].var));
      const list = out.get(goal.rel), some = columns.length > 0;
      if (some && columns.length < goal.args.length
        && !list.some((s) => s.join() === columns.join())) list.push(columns);
      for (const v of varsIn(goal)) known.add(v);
    }
  }
  return out;
}
//@end

/* ------------------------------------------------------------------ the fewest orders */
//@region st_chains
const inside = (a, b) => a.length < b.length && a.every((c) => b.includes(c));

function chains(sets) {                // as few chains as possible, holding every set
  const above = new Map(), below = new Map();         // the links in both directions
  const link = (a, tried) => {         // give a set above a, if that can be done
    for (const b of sets) {
      if (!inside(a, b) || tried.has(b)) continue;
      tried.add(b);
      if (!below.has(b) || link(below.get(b), tried)) {     // free, or its set moves
        above.set(a, b); below.set(b, a);
        return true;
      }
    }
    return false;
  };
  for (const a of sets) link(a, new Set());
  return sets.filter((a) => !below.has(a)).map((a) => {     // each chain from its start
    const chain = [a];
    while (above.has(chain.at(-1))) chain.push(above.get(chain.at(-1)));
    return chain;
  });
}

const orderOf = (chain, arity) => [...new Set([...chain.flat(), ...asWritten(arity)])];
//@end
const serves = (order, columns) => order.slice(0, columns.length).every((c) => columns.includes(c));
// relation -> orders: the fewest that serve all searches of the program, and one for a relation that is never searched
const selectOrders = (program, plan) => new Map([...searches(program, plan)].map(([name, sets]) => [name, sets.length ? chains(sets).map((c) => orderOf(c, program.arity.get(name))) : [asWritten(program.arity.get(name))]]));

/* ------------------------------------------------------------------ evaluation with chosen storage */
// kind: a name, or a function from a relation's name to a name. 'as in Chapter 13' is Joins.Indexed. For a relation of kind 'equivalence', rules that say "reflexive, symmetric, transitive" are not needed.
const kinds = [...Object.keys(Structures), 'hash table'];
const relationOf = (kind, orders) => (name, arity) => { const k = typeof kind === 'function' ? kind(name) : kind; if (k === 'equivalence') { if (arity !== 2) throw new Problem(`${name} has ${arity} columns; an equivalence relation has two`); return new Equivalence(); } return k === 'hash table' ? new Hashed(arity) : k === 'as in Chapter 13' ? new Joins.Indexed(arity) : new Ordered(arity, Structures[k], orders?.get(name) || []); };

class Merging extends Growing {        // a Growing that merges the delta in one step where the structure can do that
  advance() { if (!this.old.absorb) return super.advance(); if (this.delta.size) this.old.absorb(this.delta); this.delta = this.next; this.next = this.old.empty(); return this.delta.size > 0; }
}
// Semi-naive evaluation as in §12.8, with a fixed plan for each version. fire(rule, version, db, use) matches one version; the default is Datalog.fire.
function evaluate(program, { relation, plan = deltaFirst, join = indexJoin, fire = Datalog.fire, components = Datalog.components }) {
  const db = new Map(), use = { ...Datalog.standard, join, relation }; for (const [name, rows] of Datalog.load(program, relation)) db.set(name, new Merging(rows));
  const run = (rule, version) => { const order = plan(rule, version), at = (list) => order.map((i) => list[i]); fire({ ...rule, body: at(rule.body) }, at(version), db, use); };
  for (const { rels, rules } of components(program)) { for (const rule of rules) run(rule, rule.body.map(() => 'all')); while (Datalog.advance(rels, db)) for (const rule of rules) for (const version of Datalog.versions(rule, rels)) run(rule, version); }
  return new Map([...db].map(([name, growing]) => [name, growing.old]));
}
// A whole program with one kind of storage and the fewest orders: { db, names, program, orders, count: { lines, compares, nodes, moved, lookups, tests, stored } }; stored: lines of memory at the end.
function run(text, { kind = 'B-tree', orders, plan, limit = 2e6, ...parts } = {}) {
  const program = encode(text), chosen = orders || selectOrders(program, plan); reset(); Joins.reset(); const keep = Datalog.count.max; Datalog.count.max = limit;
  try { const db = evaluate(program, { relation: relationOf(kind, chosen), plan, ...parts }), count = { ...cost, lookups: Joins.count.lookups, tests: Datalog.count.tests }; count.stored = [...db.values()].reduce((n, r) => n + (r.lines ? r.lines() : 0), 0); return { db, names: program.names, program, orders: chosen, count }; } finally { Datalog.count.max = keep; }
}

/* ------------------------------------------------------------------ trie iterators over stored orders */
class Cursor {                         // the operations of §13.8 on any structure with from(prefix, past)
  constructor(rows) { this.rows = rows; this.path = []; this.row = undefined; this.up_ = []; }
  key() { return this.row[this.path.length]; }
  atEnd() { return this.row === undefined || compare(this.row, this.path) !== 0; }
  open() { Joins.count.lookups++; if (this.on) { this.up_.push(this.row); this.path = [...this.path, this.key()]; } else { this.on = true; this.row = this.rows.from([]); } }
  up() { if (this.path.length) { this.row = this.up_.pop(); this.path = this.path.slice(0, -1); } else this.on = false; }
  next() { Joins.count.lookups++; this.row = this.rows.from([...this.path, this.key()], true); }
  seek(v) { if (!before(this.key(), v)) return; Joins.count.lookups++; this.row = this.rows.from([...this.path, v]); }
}
class Cursors {                        // several disjoint parts read as one, such as old rows and delta
  constructor(parts) { this.parts = parts; this.live = [parts]; }
  get here() { return this.live.at(-1).filter((c) => !c.atEnd()); }
  key() { return this.here.map((c) => c.key()).reduce((a, b) => before(b, a) ? b : a); }
  atEnd() { return this.here.length === 0; }
  open() { const on = this.opened ? this.standing() : this.parts; this.opened = true; on.forEach((c) => c.open()); this.live.push(on); }
  standing() { const k = this.key(); return this.here.filter((c) => c.key() === k); }
  up() { this.live.pop().forEach((c) => c.up()); if (this.live.length === 1) this.opened = false; }
  next() { this.standing().forEach((c) => c.next()); }
  seek(v) { this.here.forEach((c) => c.seek(v)); }
}
// Leapfrog Triejoin over stored orders. A goal with a constant or a repeated variable, or a source without cursor(), falls back on the sorted copies of Chapter 13.
function* triejoin(body, sources, order = Joins.variableOrder(body, sources.map(Joins.sizeOf))) {
  const tries = body.map((goal, i) => { const vars = order.filter((v) => varsIn(goal).includes(v)), parts = Joins.partsOf(sources[i]), plain = vars.length === goal.args.length && parts.every((p) => p.cursor); return { vars, empty: !parts.length, trie: plain ? new Cursors(parts.map((p) => p.cursor(Joins.columnsOf(goal, vars)))) : new Joins.TrieIterator(Joins.trieRows(goal, sources[i], vars)) }; });
  if (tries.some((t) => t.empty || t.trie.rows && !t.trie.rows.length)) return; const env = {}; yield* level(0);
  function* level(d) { if (d === order.length) { yield { ...env }; return; } const here = tries.filter((t) => t.vars.includes(order[d])).map((t) => t.trie); for (const t of here) t.open(); for (const value of Joins.leapfrog(here)) { env[order[d]] = value; yield* level(d + 1); } delete env[order[d]]; for (const t of here) t.up(); }
}

/* ------------------------------------------------------------------ two threads and one leaf */
// The generators below are threads: next() makes one step, and between two steps any other thread may run. A third argument, if given, records what the thread knows and did.
//@region st_unsafe
function* insertUnsafe(leaf, key) {    // leaf: { slots, count }
  const me = arguments[2] || {};                                                       //#
  const n = leaf.count, i = place(leaf.slots.slice(0, n), key);
  Object.assign(me, { n, i, did: 'read' });                                            //#
  yield;
  for (let j = n; j > i; j--) leaf.slots[j] = leaf.slots[j - 1];
  leaf.slots[i] = key;
  me.did = 'write';                                                                    //#
  yield;
  leaf.count = n + 1;
  me.did = 'count';                                                                    //#
}
//@end
//@region st_checked
function* insertChecked(leaf, key) {   // leaf: { slots, count, version }
  const me = arguments[2] || {};                                                       //#
  for (;;) {
    const seen = leaf.version, n = leaf.count, i = place(leaf.slots.slice(0, n), key);
    Object.assign(me, { n, i, seen, did: 'read' });                                    //#
    yield;
    const mine = seen % 2 === 0 && takeLock(leaf, seen);
    me.did = mine ? 'lock' : 'again'; me.retries = (me.retries || 0) + !mine;          //#
    yield;
    if (!mine) continue;                         // somebody wrote: read again
    for (let j = n; j > i; j--) leaf.slots[j] = leaf.slots[j - 1];
    leaf.slots[i] = key;
    me.did = 'write';                                                                  //#
    yield;
    leaf.count = n + 1;
    me.did = 'count';                                                                  //#
    yield;
    leaf.version = seen + 2;                     // even again: the lock is given back
    me.did = 'unlock';                                                                 //#
    return;
  }
}

function takeLock(leaf, seen) {        // one instruction of the processor: no thread
  if (leaf.version !== seen) return false;       // can run between test and write
  leaf.version = seen + 1;             // odd: a writer is at work
  return true;
}
//@end

/* ------------------------------------------------------------------ a simulated machine */
//@region st_simulate
function simulate(threads) {           // a thread yields the ticks of its next step
  const clock = threads.map(() => 0), running = new Set(threads.keys());
  while (running.size > 0) {
    const t = [...running].reduce((a, b) => clock[b] < clock[a] ? b : a);  // earliest
    const { done, value } = threads[t].next();
    if (done) running.delete(t); else clock[t] += value;
  }
  return Math.max(...clock);           // the time at which the last one has finished
}
//@end
const inTurn = (threads, pick) => { const live = threads.map((_, t) => t); while (live.length) { const j = pick(live.length); if (threads[live[j]].next().done) live.splice(j, 1); } };   // any other schedule, for tests

// Insertion by several threads into one B-tree with a version in every node, as insertChecked does it for one leaf. Every yield is one tick
// for each line read or written. A node counts as read only if its version is still the same afterwards. A full node is split when it is met:
// so at most two nodes are locked, and nothing has to go back up. log: { retries, waits, doing }. Returns true if the row is new.
function* insertVersions(tree, row, log = {}) {
  let tries = 0; const lose = () => { tries++; log.retries = (log.retries || 0) + 1; };
  attempt: for (;;) {
    log.doing = tries ? 'again' : 'insert'; let above = null, seenAbove = 0, node = tree.root; yield 1;
    let seen = node.version; if (seen % 2 || tree.root !== node) { lose(); continue; }
    for (;;) {
      const i = place(node.rows, row), found = i < node.rows.length && compare(node.rows[i], row) === 0, full = tree.full(node), child = node.children && node.children[i];
      if (above) yield 1;              // the root's line was paid for with its version
      if (node.version !== seen) { lose(); continue attempt; }
      if (found) return false;
      if (full) {
        if (above && !takeLock(above, seenAbove)) { lose(); continue attempt; }
        if (!takeLock(node, seen)) { if (above) above.version++; lose(); continue attempt; }
        yield 1; if (above) tree.split(above, above.children.indexOf(node)); else tree.grow();
        yield 3; node.version++; if (above) above.version++; continue attempt;
      }
      if (!child) { if (!takeLock(node, seen)) { lose(); continue attempt; } yield 1; node.rows.splice(i, 0, row); tree.size++; yield 1; node.version++; return true; }
      const next = child.version; yield 1;                  // the line with the children
      if (next % 2 || node.version !== seen) { lose(); continue attempt; }
      above = node; seenAbove = seen; node = child; seen = next;
    }
  }
}
// The same with one lock for the whole tree.
function* insertOneLock(tree, row, log = {}) {
  while (tree.locked) { log.doing = 'wait'; log.waits = (log.waits || 0) + 1; yield 1; }
  tree.locked = true; log.doing = 'insert'; yield 1; const from = cost.lines, isNew = tree.insert(row); yield cost.lines - from + (isNew ? 1 : 0); tree.locked = false; yield 1; return isNew;
}
const inserts = { 'a version in every node': insertVersions, 'one lock for the tree': insertOneLock };

// The outer loop of a rule, divided among threads. rows: one iterator that all threads share, or a list for each.
//@region st_outer
function matchRows(rows, rule, sources, insert) {      // the work of one thread
  for (const row of rows)              // rows: one iterator for all threads
    for (const env of indexJoin(rule.body, [new Set([row]), ...sources.slice(1)]))
      insert(build(rule.head, env));
}
//@end
// The same loop as a thread of the simulated machine: it yields the ticks of each step.
//@region st_thread
function* thread(rows, { rule, sources, target, insert }) {
  const log = arguments[1].log || {};                                                  //#
  for (const row of rows) {            // the outer loop: rows of the first goal
    const join = indexJoin(rule.body, [new Set([row]), ...sources.slice(1)]);
    for (;;) {
      const before = cost.lines, { done, value: env } = join.next();
      log.doing = 'join';                                                              //#
      yield cost.lines - before;       // one tick for every line
      if (done) break;
      yield* insert(target, build(rule.head, env));
    }
  }
}
//@end
// Matches one version of a rule with several threads: { ticks, logs: [{ join, insert, wait, again, end, rows, … }], marks }. how: 'in turn' (each thread takes the next row when it is free) or a list of lists of rows.
function* addTo(growing, row, log, insert) {        // Growing.add for threads: old rows and delta are only read
  const from = cost.lines, known = growing.old.has(row) || growing.delta.has(row); log.doing = 'insert'; yield cost.lines - from; if (known) return;
  const [first, ...others] = growing.next.copies; if (yield* insert(first.rows, arrange(row, first.order), log)) { log.added++; for (const { order, rows } of others) yield* insert(rows, arrange(row, order), log); }
}
function matchParallel(rule, version, db, { threads = 1, insert = insertVersions, how = 'in turn', keep = false, schedule } = {}) {
  const sources = rule.body.map((g, i) => db.get(g.rel)[version[i]]), rows = [...sources[0]], shared = rows[Symbol.iterator](), logs = Array.from({ length: threads }, () => ({ join: 0, insert: 0, wait: 0, again: 0, retries: 0, waits: 0, added: 0, end: 0, doing: '', marks: [] })), target = db.get(rule.head.rel);
  const timed = function* (t, log) { const it = thread(t, { rule, sources, target, insert: (g, row) => addTo(g, row, log, insert), log }); for (; ;) { const { done, value } = it.next(); if (done) return; log[log.doing] += value; if (keep && value) { const m = log.marks.at(-1); if (m && m.doing === log.doing) m.to = log.end + value; else log.marks.push({ doing: log.doing, from: log.end, to: log.end + value }); } log.end += value; if (value) yield value; } };
  const list = logs.map((log, t) => timed(how === 'in turn' ? shared : how[t] || [], log)), done = (ticks) => ({ ticks, logs });
  if (schedule) { inTurn(list, schedule); return done(0); } return done(simulate(list));
}
// A whole program with threads: { db, ticks }. Every join is divided; the threads wait for each other at the end of each join.
function runParallel(text, { threads = 1, insert, plan, schedule, kind = 'B-tree' } = {}) {
  const program = encode(text), orders = selectOrders(program, plan); let ticks = 0, retries = 0, waits = 0; reset();
  const db = evaluate(program, { relation: relationOf(kind, orders), plan, fire: (rule, version, d) => { const r = matchParallel(rule, version, d, { threads, insert, schedule }); ticks += r.ticks; r.logs.forEach((l) => { retries += l.retries; waits += l.waits; }); } });
  return { db, names: program.names, program, ticks, retries, waits };
}

/* ------------------------------------------------------------------ dividing rows among workers */
const hash = (value) => mix([value]) >>> 7;    // a number that depends on the value and looks random
//@region st_partition
function partition(rows, workers, column) {      // one value decides about the row
  const parts = Array.from({ length: workers }, () => []);
  for (const row of rows) parts[hash(row[column]) % workers].push(row);
  return parts;
}
//@end
// Each worker matches the whole body for its rows of the first goal: [{ rows, lines, matches, needs: [distinct rows used of goal 1, 2, …] }]
function spread(body, sources, parts) {
  return parts.map((rows) => { const needs = body.slice(1).map(() => new Set()), from = cost.lines; let matches = 0; for (const row of rows) for (const env of indexJoin(body, [new Set([row]), ...sources.slice(1)])) { matches++; body.slice(1).forEach((g, i) => needs[i].add(build(g, env).join())); } return { rows, matches, lines: cost.lines - from, needs: needs.map((s) => s.size) }; });
}

return { WORDS, cost, reset, operation, measure, touches, compare, place, SortedRows, Node, BTree, DenseTrie, Ordered, Hashed, UnionFind, Equivalence, Structures, kinds, relationOf, capacityFor, asWritten, arrange, encode, decode, deltaFirst, versionsOf, searches, inside, chains, orderOf, serves, selectOrders, Merging, evaluate, run, Cursor, Cursors, triejoin, insertUnsafe, insertChecked, takeLock, simulate, inTurn, insertVersions, insertOneLock, inserts, matchRows, matchParallel, runParallel, hash, partition, spread };
})();
globalThis.Storage = Storage;
