// From the vdbe IR to SQLite's operations: put the blocks in a row, give the values registers, turn edges into
// addresses.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, BlockOf, Edge, Fn } from '@go-go-golems/compiler-toolkit';
import { allCursors, mainOf, metaOf, NOTHING, vdbe, verify } from './vdbe.ts';
import type { Cursor, Program, Scalar } from './vdbe.ts';

/** The fourth operand: a number, the size of a temporary B-tree's key, a name in the schema, a text, or a function. */
export type P4 =
  | { readonly int: number }
  | { readonly key: number }
  | { readonly index: string }
  | { readonly table: string }
  | { readonly text: string }
  | { readonly code: number }
  /** Something else, in a program that SQLite wrote (database.ts reads it). It cannot be sent back. */
  | { readonly other: true };
export interface Operation {
  readonly op: string;
  readonly p1: number;
  /** In a jump, the position of the operation it goes to. */
  p2: number;
  readonly p3: number;
  readonly p4: P4 | null;
  readonly p5: number;
  /** What the operation works on, for a reader. */
  readonly note: string;
  /** The place in the source it comes from. */
  readonly from: string | null;
}
export interface Bytecode {
  readonly ops: readonly Operation[];
  readonly registers: number;
  readonly cursors: number;
  readonly columns: readonly string[];
}

type Block = BlockOf<typeof vdbe>;

/** The operations whose p2 is an address. database.ts checks this against the build it runs. */
export const JUMPS: ReadonlySet<string> = new Set([
  'Goto',
  'Once',
  'Rewind',
  'Next',
  'SeekGE',
  'IdxGT',
  'SeekRowid',
  'Found',
  'NotFound',
  'Eq',
  'Ne',
]);
// flags in p5
const USE_SEEK_RESULT = 0x10;
const APPEND = 0x08;
const NULLS_ARE_EQUAL = 0x80;

const edgesOf = (b: Block): Edge<any>[] => (b.terminator as AnyValue).edges;
const target = (e: Edge<any>) => e.block as Block;

/** An edge that carries values out of a two-way jump gets a block of its own, where they are moved. */
const splitEdges = tk
  .pass('split edges')
  .doc({ summary: 'Give an edge with block arguments a block of its own when its terminator has other edges.' })
  .run(f => {
    for (const block of [...f.blocks]) {
      const t = block.terminator;
      if (!t || t.edges.length < 2) continue;
      t.edges.forEach((e: Edge<any>, i: number) => {
        if (!e.args.length) return;
        const via = f.addBlock('via');
        f.builder(via).jump(e.block!.to(...e.args));
        t.setEdge(i, via.to());
      });
    }
  });

/** SQLite's program for `main`. The IR is checked first, since SQLite runs what it gets. */
export function assemble(program: Program): Bytecode {
  const f = mainOf(verify(program).clone().apply(splitEdges)) as unknown as Fn<any> & { entry: Block };
  const cursors = f.get(allCursors);
  const blocks = tk.std.depthFirst(f).rpo as Block[];
  const registers = new Registers(f, blocks);
  const same = (e: Edge<any>) => e.args.every((x, i) => registers.agree(x, target(e).params[i]));

  /** Where an edge really leads: past blocks that only jump on and move nothing. */
  function destination(b: Block): Block {
    const seen = new Set<Block>();
    for (;;) {
      const [e] = edgesOf(b);
      if (
        seen.has(b) ||
        (b.terminator as AnyValue).kind !== 'jump' ||
        b.values().length > 1 ||
        b.params.length ||
        !same(e)
      )
        return b;
      seen.add(b);
      b = target(e);
    }
  }
  const line = layout(f.entry, destination);

  const ops: Operation[] = [];
  const constants: Operation[] = [];
  const loaded = new Map<number, AnyValue>();
  const start = new Map<Block, number>();
  const jumps: [number, Block][] = [];
  let from: string | null = null;
  function emit(op: string, p1 = 0, p2 = 0, p3 = 0, p4: P4 | null = null, note = '', p5 = 0): number {
    return ops.push({ op, p1, p2, p3, p4, p5, note, from }) - 1;
  }
  const jump = (at: number, to: Block) => {
    jumps.push([at, destination(to)]);
  };

  const load = (x: AnyValue, register: number): Operation => ({
    ...loadConstant(x.value, register),
    from: x.loc?.where ?? null,
  });
  /** A constant is loaded once, before the first block, into every register that needs it. */
  function keep(x: AnyValue, register: number): void {
    if (loaded.has(register)) return;
    loaded.set(register, x);
    constants.push(load(x, register));
  }
  /** Values side by side, as operations that take several registers want them. Returns the first register. */
  function gather(v: AnyValue, values: readonly AnyValue[]): number {
    const first = registers.group(v);
    values.forEach((x, i) => {
      if (registers.of(x) === first + i) return;
      if (x.is('const')) keep(x, first + i);
      else emit('SCopy', registers.of(x), first + i);
    });
    return first;
  }
  /** Move an edge's arguments into its block's parameters, all at once. */
  function carry(e: Edge<any>): void {
    const moves = e.args.map((x, i) => [x, target(e).params[i]] as const).filter(([x, p]) => !registers.agree(x, p));
    const written = new Set(moves.map(([, p]) => registers.of(p)));
    const put = (x: AnyValue, register: number) => {
      if (x.is('const')) ops.push(load(x, register));
      else emit('Copy', registers.of(x), register);
    };
    if (!moves.some(([x]) => !x.is('const') && written.has(registers.of(x)))) {
      for (const [x, p] of moves) put(x as AnyValue, registers.of(p));
      return;
    }
    const temporary = moves.map(([x]) => {
      const r = registers.fresh();
      put(x as AnyValue, r);
      return r;
    });
    moves.forEach(([, p], i) => emit('Copy', temporary[i], registers.of(p)));
  }

  // A search that found nothing leaves the cursor where the row belongs. An insert right after it need not search
  // again.
  const searched = new Map<Block, { readonly on: Cursor; readonly key: readonly AnyValue[] }>();
  function onlyWayIn(edge: Edge<any>, end: Block): boolean {
    for (let b = target(edge); ; b = target(edgesOf(b)[0])) {
      if (b.preds.length !== 1) return false;
      if (b === end) return true;
    }
  }

  line.forEach((block, i) => {
    start.set(block, ops.length);
    const follows = line[i + 1];
    for (const v of block.values() as AnyValue[]) {
      from = v.loc?.where ?? null;
      const on: Cursor = v.attrs.on;
      const n = on?.id;
      const kind: string = v.kind;
      switch (kind) {
        case 'arg':
          break;
        case 'const':
          if (v.uses.length) keep(v, registers.of(v));
          break;
        case 'open':
          if (on.shares) emit('OpenDup', n, on.shares.id, 0, null, on.name);
          else if (on.kind === 'table')
            emit('OpenRead', n, 0, 0, on.index ? { index: on.index } : { table: on.table }, on.name);
          else if (on.kind === 'set') emit('OpenEphemeral', n, on.order.length, 0, { key: on.order.length }, on.name);
          else emit('OpenEphemeral', n, widest(f, on), 0, null, on.name);
          break;
        case 'column': {
          const rowid = on.kind === 'table' && (v.at === on.rowid || (!on.index && on.order[v.at] < 0));
          if (rowid) emit('Rowid', n, registers.of(v), 0, null, on.name + '.rowid');
          else {
            emit('Column', n, v.at, registers.of(v), null, on.name + '.' + v.at);
            // SQLite stores 1.0 as 1 where a column prefers reals.
            if (on.kind === 'table' && on.columns?.[on.order[v.at]]?.affinity === 'E')
              emit('RealAffinity', registers.of(v));
          }
          break;
        }
        case 'record': {
          const first = gather(v, v.args);
          emit('MakeRecord', first, v.args.length, registers.of(v));
          break;
        }
        case 'insert': {
          const row: AnyValue = v.args[0];
          if (on.kind === 'list') {
            const rowid = registers.fresh();
            emit('NewRowid', n, rowid);
            emit('Insert', n, registers.of(row), rowid, null, on.name, APPEND);
            break;
          }
          const last = searched.get(block);
          const ready =
            last?.on === on && last.key.length === row.args.length && last.key.every((x, k) => x === row.args[k]);
          emit(
            'IdxInsert',
            n,
            registers.of(row),
            registers.group(row),
            { int: row.args.length },
            on.name,
            ready ? USE_SEEK_RESULT : 0,
          );
          break;
        }
        case 'add': {
          const [x, y] = v.args;
          if (y.is('const') && registers.agree(v, x)) emit('AddImm', registers.of(v), Number(y.value));
          else emit('Add', registers.of(x), registers.of(y), registers.of(v));
          break;
        }
        case 'convert':
          emit('Copy', registers.of(v.args[0]), registers.of(v));
          emit('Affinity', registers.of(v), 1, 0, { text: v.to });
          break;
        case 'drop':
          emit('Delete', n, 0, 0, null, on.name);
          break;
        case 'follow':
          emit('DeferredSeek', v.from.id, 0, n, null, on.name);
          break;
        case 'row':
          emit('ResultRow', gather(v, v.args), v.args.length);
          break;
        case 'ret':
          emit('Halt');
          break;
        case 'jump': {
          const [e] = v.edges;
          carry(e);
          if (destination(target(e)) !== follows) jump(emit('Goto'), target(e));
          break;
        }
        default: {
          const [yes, no] = v.edges.map((e: Edge<any>) => destination(target(e))) as [Block, Block];
          /**
           * `op` jumps on the outcome `to` and falls through on the other. `opposite` does the reverse, where there
           * is one.
           */
          const ask = (
            op: string,
            opposite: string | null,
            to: Block,
            other: Block,
            p3 = 0,
            p4: P4 | null = null,
            p5 = 0,
            p1 = n,
          ) => {
            if (to === follows && opposite) {
              jump(emit(opposite, p1, 0, p3, p4, on?.name ?? '', p5), other);
              return;
            }
            jump(emit(op, p1, 0, p3, p4, on?.name ?? '', p5), to);
            if (other !== follows) jump(emit('Goto'), other);
          };
          switch (kind) {
            case 'rewind':
              ask('Rewind', null, no, yes);
              break;
            case 'next':
              ask('Next', null, yes, no);
              break;
            case 'take': {
              // Rewind the first time, Next afterwards
              const once = emit('Once');
              jump(emit('Rewind', n, 0, 0, null, on.name), no);
              jump(emit('Goto'), yes);
              ops[once].p2 = ops.length;
              ask('Next', null, yes, no);
              break;
            }
            case 'find':
              ask('SeekRowid', null, no, yes, registers.of(v.own[0]));
              break;
            case 'same':
              ask('Eq', 'Ne', yes, no, registers.of(v.own[1]), null, NULLS_ARE_EQUAL, registers.of(v.own[0]));
              break;
            case 'seek':
            case 'match': {
              const key = gather(v, v.own);
              ask(kind === 'seek' ? 'SeekGE' : 'IdxGT', null, no, yes, key, { int: v.own.length });
              break;
            }
            case 'has': {
              const key = gather(v, v.own);
              ask('Found', 'NotFound', yes, no, key, { int: v.own.length });
              if (onlyWayIn(v.edges[1], no)) searched.set(no, { on, key: v.own });
              break;
            }
            default:
              throw Error('no operation for ' + v);
          }
        }
      }
    }
  });

  const shift = constants.length;
  for (const o of ops) if (o.op === 'Once') o.p2 += shift;
  for (const [at, block] of jumps) ops[at].p2 = start.get(block)! + shift;
  return {
    ops: [...constants, ...ops],
    registers: registers.count,
    cursors: Math.max(-1, ...cursors.map(c => c.id)) + 1,
    columns: metaOf(f).columns,
  };
}

/** The operation that puts a constant into a register. */
export function loadConstant(x: Scalar, register: number): Operation {
  const load = (op: string, p1: number, p4: P4 | null = null): Operation => ({
    op,
    p1,
    p2: register,
    p3: 0,
    p4,
    p5: 0,
    note: '',
    from: null,
  });
  if (x === null || x === NOTHING) return load('Null', x === NOTHING ? 1 : 0);
  if (typeof x === 'string') return load('String8', 0, { text: x });
  if (BigInt.asIntN(32, x) !== x) throw Error('a constant does not fit into 32 bits: ' + x);
  return load('Integer', Number(x));
}

/** How many columns the widest row of a list has. */
const widest = (f: Fn<any>, list: Cursor) =>
  Math.max(
    1,
    ...(f.values('insert') as AnyValue[]).filter(v => (v.on.shares ?? v.on) === list).map(v => v.args[0].args.length),
  );

/** Follow the edge that falls through first, so that a loop's body stands before what comes after the loop. */
function layout(entry: Block, destination: (b: Block) => Block): Block[] {
  const line: Block[] = [];
  const seen = new Set<Block>();
  const work = [entry];
  while (work.length) {
    let b: Block | undefined = work.pop();
    while (b && !seen.has(b)) {
      seen.add(b);
      line.push(b);
      const next: Block[] = edgesOf(b).map(e => destination(target(e)));
      if ((b.terminator as AnyValue).kind === 'next') next.reverse(); // Next jumps to its loop and falls out of it
      work.push(...next.slice(1).filter(x => !seen.has(x)));
      b = next[0];
    }
  }
  return line;
}

/**
 * A register for every value. An operation that takes several registers wants them side by side, so each such group
 * gets a run of registers, those in the innermost loops first. A value has its home in the first group that asks for
 * it, and is copied into the others.
 */
class Registers {
  count = 0;
  readonly #home = new Map<AnyValue, number>();
  readonly #groups = new Map<AnyValue, number>();
  constructor(f: Fn<any>, blocks: readonly Block[]) {
    const loops = f.get(tk.std.loops);
    const groups: { v: AnyValue; values: readonly AnyValue[]; depth: number }[] = [];
    const kinds = new Set(['seek', 'match', 'has']);
    for (const b of blocks)
      for (const v of b.values() as AnyValue[]) {
        const values: readonly AnyValue[] = kinds.has(v.kind)
          ? v.own
          : v.kind === 'record' || v.kind === 'row'
            ? v.args
            : [];
        if (values.length) groups.push({ v, values, depth: loops.depthOf(b) });
      }
    for (const { v, values } of groups.sort((a, b) => b.depth - a.depth || b.values.length - a.values.length)) {
      const first = this.#home.get(values[0]);
      if (first !== undefined && values.every((x, i) => this.#home.get(x) === first + i)) {
        this.#groups.set(v, first);
        continue;
      }
      const run = this.count + 1;
      this.count += values.length;
      this.#groups.set(v, run);
      values.forEach((x, i) => {
        if (!this.#home.has(x)) this.#home.set(x, run + i);
      });
    }
    this.#share(f, blocks);
  }
  fresh(): number {
    return ++this.count;
  }
  of(x: AnyValue): number {
    const home = this.#home.get(x);
    if (home !== undefined) return home;
    this.#home.set(x, ++this.count);
    return this.count;
  }
  /** The first register of an operation's operands. */
  group(v: AnyValue): number {
    return this.#groups.get(v)!;
  }
  agree(x: AnyValue, y: AnyValue): boolean {
    return this.#home.has(x) && this.#home.get(x) === this.#home.get(y);
  }

  /**
   * A counter that goes round a loop is a different value in each block it passes. If no two of them are needed at
   * the same time, they share a register, and the moves on the edges disappear.
   */
  #share(f: Fn<any>, blocks: readonly Block[]): void {
    const loops = f.get(tk.std.loops);
    const moves: { to: AnyValue; from: AnyValue; depth: number }[] = [];
    for (const b of blocks) {
      const depth = loops.depthOf(b);
      for (const v of b.values() as AnyValue[]) if (v.kind === 'add') moves.push({ to: v, from: v.args[0], depth });
      for (const e of edgesOf(b)) e.args.forEach((x, i) => moves.push({ to: target(e).params[i], from: x, depth }));
    }
    if (!moves.length) return;
    const live = tk.std.liveness(f);
    const clashes = new Map<AnyValue, Set<AnyValue>>();
    const clash = (x: AnyValue, y: AnyValue) => {
      if (x === y) return;
      for (const [a, b] of [
        [x, y],
        [y, x],
      ])
        clashes.set(a, (clashes.get(a) ?? new Set()).add(b));
    };
    for (const b of blocks) {
      const values = (b.values() as AnyValue[]).filter(v => v.kind !== 'arg');
      const entering = new Set<AnyValue>([...live.before(b, 0), ...b.params]);
      for (const p of b.params) for (const x of entering) clash(p, x);
      values.forEach((v, i) => {
        if (v.hasResult && i + 1 < values.length) for (const x of live.before(b, i + 1)) clash(v, x);
      });
    }
    const webs = new Map<AnyValue, Set<AnyValue>>();
    const web = (x: AnyValue) => webs.get(x) ?? (webs.set(x, new Set([x])), webs.get(x)!);
    const home = (values: ReadonlySet<AnyValue>) => {
      for (const x of values) if (this.#home.has(x)) return this.#home.get(x);
    };
    for (const { to, from } of moves.sort((a, b) => b.depth - a.depth)) {
      if (to.is('const') || from.is('const')) continue;
      const a = web(to);
      const b = web(from);
      const x = home(a);
      const y = home(b);
      if (a === b || (x !== undefined && y !== undefined && x !== y)) continue;
      if ([...a].some(v => [...b].some(w => clashes.get(v)?.has(w)))) continue;
      for (const v of b) {
        a.add(v);
        webs.set(v, a);
      }
    }
    for (const values of new Set(webs.values()))
      if (values.size > 1) {
        const register = home(values) ?? this.fresh();
        for (const x of values) this.#home.set(x, register);
      }
  }
}

/** The program as text, the addresses as SQLite will number them: Init comes first. */
export function listing(program: Bytecode): string {
  const operand = (p: P4 | null) =>
    p === null
      ? ''
      : 'int' in p
        ? String(p.int)
        : 'key' in p
          ? 'key ' + p.key
          : 'index' in p
            ? 'index ' + p.index
            : 'table' in p
              ? 'table ' + p.table
              : 'text' in p
                ? JSON.stringify(p.text)
                : 'code' in p
                  ? 'function ' + p.code
                  : '...';
  return program.ops
    .map((o, i) =>
      [
        String(i + 1).padStart(4),
        ' ' + o.op.padEnd(13),
        String(o.p1).padStart(4),
        String(o.p2 + (JUMPS.has(o.op) ? 1 : 0)).padStart(4),
        String(o.p3).padStart(4),
        ' ' + operand(o.p4).padEnd(14),
        o.note,
      ]
        .join(' ')
        .trimEnd(),
    )
    .join('\n');
}
