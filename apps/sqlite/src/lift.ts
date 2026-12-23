// A program SQLite wrote, back into the vdbe IR. Registers become values. A coroutine or a subroutine keeps an
// address in a register and jumps to it later. Those addresses are known while reading, so they are followed here,
// and every way through a coroutine becomes plain control flow.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, BlockOf, Edge } from '@go-go-golems/compiler-toolkit';
import { mainOf, metaOf, NOTHING, vdbe, verify } from './vdbe.ts';
import type { Cursor, ListCursor, Path, Program, Scalar, SetCursor, TableCursor, V } from './vdbe.ts';
import type { Operation } from './assemble.ts';
import { identity } from './lower.ts';

/** A statement's program as it stands in SQLite (database.ts reads it): the operations by address, Init first. */
export interface Decoded {
  readonly ops: readonly (Omit<Operation, 'note' | 'from'> & { readonly jump: boolean })[];
  readonly columns: readonly string[];
  /** The table or index whose B-tree starts on this page. */
  readonly root: (page: number) => Path | undefined;
}

/** SQLite's plan uses something this reader does not know. The statement is unchanged and runs as it is. */
export class Unread extends Error {}

// No effect on the answer: checks SQLite adds again, hints, and Bloom filters, which only save lookups.
const IGNORED = new Set([
  'Transaction',
  'Noop',
  'Explain',
  'ReleaseReg',
  'CursorHint',
  'TableLock',
  'IfEmpty',
  'AggFinal',
  'NewRowid',
  'Filter',
  'FilterAdd',
]);

type Block = BlockOf<typeof vdbe>;
/** Addresses in registers, by register, and which `Once` operations have run. */
type Known = ReadonlyMap<number | string, number>;
interface State {
  readonly pc: number;
  readonly known: Known;
  readonly block: Block;
  ready: boolean;
}

export function lift({ ops, columns, root }: Decoded): Program {
  const unread = (pc: number, why?: string): never => {
    throw new Unread('operation ' + pc + ', ' + ops[pc].op + (why ? ': ' + why : ', is not read yet'));
  };
  const keyOf = (pc: number) => {
    const { p4 } = ops[pc];
    return p4 && 'key' in p4 ? p4.key : null;
  };
  const countOf = (pc: number) => {
    const { p4 } = ops[pc];
    return p4 && 'int' in p4 ? p4.int : 0;
  };
  const textOf = (pc: number) => {
    const { p4 } = ops[pc];
    return p4 && 'text' in p4 ? p4.text : null;
  };
  /** A Bloom filter starts as a Blob without content. A Blob with content is a value. */
  const makesFilter = (pc: number) => ops[pc].op === 'Blob' && !ops[pc].p4;
  // A block starts wherever a jump can land.
  const landings = new Set(
    ops.flatMap(o => (o.op === 'Goto' || (o.jump && !['InitCoroutine', 'Yield', 'Init'].includes(o.op)) ? [o.p2] : [])),
  );
  const { on, content } = openings();
  /** Registers that count: SQLite sets them to NULL and lets the aggregate begin at zero. */
  const counters = new Set(ops.filter(o => o.op.startsWith('AggStep')).map(o => o.p3));

  function openings() {
    const on = new Map<number, Cursor>();
    const content = new Map<number, number>();
    ops.forEach((o, pc) => {
      let made: Cursor;
      const id = on.size;
      if (o.op === 'OpenRead') {
        const path = o.p3 ? undefined : root(o.p2);
        if (!path) return unread(pc, 'its table or index is not a plain one of the main database');
        made = { id, name: path.table, kind: 'table', ...path } satisfies TableCursor;
      } else if (o.op === 'OpenEphemeral' || o.op === 'OpenAutoindex') {
        const key = keyOf(pc);
        if (!key && o.p4) return unread(pc, 'its rows are sorted in a way of their own');
        made = key
          ? ({ id, name: 'set' + o.p1, kind: 'set', order: identity(key) } satisfies SetCursor)
          : ({ id, name: 'list' + o.p1, kind: 'list', order: identity(o.p2) } satisfies ListCursor);
      } else if (o.op === 'OpenPseudo') {
        content.set(o.p1, o.p2); // a cursor on one row, which stands in a register
        return;
      } else if (o.op.startsWith('Open')) return unread(pc);
      else return;
      if (on.has(o.p1)) return unread(pc, 'cursor ' + o.p1 + ' is opened in two places');
      on.set(o.p1, made);
    });
    return { on, content };
  }

  // SSA construction needs to know when it has seen every way into a block. The first run only counts them.
  const ways = new Map<string, number>();
  build(null, ways);
  const module = build(ways, new Map());
  metaOf(mainOf(module)).columns = [...columns];
  try {
    return verify(module);
  } catch (e) {
    throw new Unread('its program was misread', { cause: e });
  }

  function build(expected: ReadonlyMap<string, number> | null, entered: Map<string, number>): Program {
    const m = vdbe.module();
    m.fn('main', [], b => {
      const variables = new Map<string | number, number>();
      const variable = (r: string | number) =>
        variables.get(r) ?? (variables.set(r, variables.size), variables.size - 1);
      const ssa = tk.std.ssaBuilder(b, {
        parameter: (b, block) => b.params(block, 1)[0],
        initial: b => b.const({ value: null }),
      });
      let address = 0; // of the operation that is being read
      const readFirst = new Map<string | number, number>();
      const written = new Set<string | number>();
      const read = (r: string | number) => {
        if (!readFirst.has(r)) readFirst.set(r, address);
        return ssa.readVar(variable(r), b.current as Block) as V;
      };
      let addresses: Map<number | string, number>; // the registers that hold one here
      const write = (r: string | number, v: AnyValue) => {
        written.add(r);
        addresses.delete(r);
        ssa.writeVar(variable(r), b.current as Block, v as V);
      };
      const constant = (value: Scalar) => b.const({ value }) as V;
      const registers = (first: number, n: number) => identity(n).map(i => first + i);

      const states = new Map<string, State>();
      const work: State[] = [];
      /** The block for an address with these addresses known. One address can have several, one for each caller. */
      function state(pc: number, known: Known): Edge<any> {
        const key = pc + '|' + [...known].sort().join();
        let s = states.get(key);
        if (!s) {
          const again = [...states.values()].some(x => x.pc === pc);
          s = {
            pc,
            known,
            block: ssa.adopt(b.block('at' + pc + (again ? '_' + states.size : '')) as Block) as Block,
            ready: false,
          };
          states.set(key, s);
          work.push(s);
        }
        entered.set(key, (entered.get(key) ?? 0) + 1);
        s.ready = entered.get(key) === expected?.get(key);
        return s.block.to();
      }
      const leave = (pc: number, known: Known) => {
        b.jump(state(pc, known));
        ssa.edgesOut();
      };

      /** A register that a cursor reads as a row keeps the row's columns as variables of their own. */
      const rows = new Set(content.values());
      const writeRow = (r: number, values: readonly AnyValue[]) => {
        write(r, b.record(...(values as V[])));
        if (rows.has(r)) values.forEach((v, i) => write(r + '.' + i, v));
      };
      function record(r: number, pc: number): AnyValue {
        const v: AnyValue = read(r);
        if (v.is('record')) return v;
        // The counting run needs no answer.
        return expected ? unread(pc, 'its row is built somewhere else') : b.record();
      }
      /** SQLite writes the type a value is converted to as a letter. Below B there is nothing to convert. */
      const typed = (v: AnyValue, to: string | undefined) =>
        !to || to < 'B' || to > 'F' ? v : b.convert(v as V, { to });

      const first = state(ops[0].p2, new Map());
      b.jump(first);
      ssa.edgesOut();
      while (work.length) {
        const s = work.shift()!;
        const known = (addresses = new Map(s.known));
        b.at(s.block);
        if (s.ready) ssa.seal(s.block);
        for (let pc = s.pc; ; pc++) {
          if (pc !== s.pc && landings.has(pc)) {
            leave(pc, known);
            break;
          }
          if (step(pc, known)) break;
        }
      }
      for (const block of b.fn.blocks) if (block !== b.fn.entry && !ssa.sealed.has(block)) ssa.seal(block);
      // SQLite never reads a register that has no value. So an operation that gives it one was passed over here.
      for (const [r, pc] of readFirst) if (!written.has(r)) unread(pc, 'register ' + r + ' never gets a value');

      /** One operation. True if it ends the block. */
      function step(pc: number, known: Map<number | string, number>): boolean {
        const o = ops[pc];
        const { op, p1, p2, p3 } = o;
        const c = on.get(p1)!;
        address = pc;
        b.loc(String(pc));
        const ask = (kind: string, own: readonly AnyValue[], yes: number, no: number, attrs = {}): true => {
          b.branch(kind, own as V[], [state(yes, known), state(no, known)], attrs);
          ssa.edgesOut();
          return true;
        };
        if (IGNORED.has(op) || makesFilter(pc)) return false;
        switch (op) {
          // control
          case 'Init':
          case 'Goto':
            leave(p2, known);
            return true;
          case 'Halt':
            if (p1) unread(pc, 'it ends with an error');
            b.ret();
            return true;
          case 'Once': {
            let next = pc + 1;
            while (ops[next].op === 'Explain') next++;
            // If a Bloom filter is made here, everything behind the Once is there to fill it.
            if (known.has('once' + pc) || makesFilter(next)) {
              leave(p2, known);
              return true;
            }
            known.set('once' + pc, 1);
            return false;
          }
          case 'InitCoroutine':
            known.set(p1, p3 - 1);
            if (!p2) return false;
            leave(p2, known);
            return true;
          case 'Yield': {
            const to = known.get(p1)! + 1;
            known.set(p1, pc);
            leave(to, known);
            return true;
          }
          case 'EndCoroutine': {
            const caller = known.get(p1)!;
            known.delete(p1);
            leave(ops[caller].p2, known);
            return true;
          }
          case 'BeginSubrtn':
            known.delete(p2);
            return false;
          case 'Gosub':
            known.set(p1, pc);
            leave(p2, known);
            return true;
          case 'Return': {
            const caller = known.get(p1);
            if (caller === undefined) return false;
            leave(caller + 1, known);
            return true;
          }

          // values
          case 'Null':
            for (let r = p2; r <= Math.max(p2, p3); r++) write(r, constant(counters.has(r) ? 0n : p1 ? NOTHING : null));
            return false;
          case 'Integer':
            write(p2, constant(BigInt(p1)));
            return false;
          case 'String8':
          case 'String':
            write(p2, constant(textOf(pc)));
            return false;
          case 'Copy':
            for (const i of identity(p3 + 1)) write(p2 + i, read(p1 + i));
            return false;
          case 'SCopy':
            write(p2, read(p1));
            return false;
          case 'Move':
            for (const i of identity(p3)) write(p2 + i, read(p1 + i));
            return false;
          case 'Affinity':
            for (const i of identity(p2)) write(p1 + i, typed(read(p1 + i), textOf(pc)![i]));
            return false;
          case 'RealAffinity':
            write(p1, typed(read(p1), 'E'));
            return false;
          case 'MakeRecord':
            writeRow(
              p3,
              registers(p1, p2).map((r, i) => typed(read(r), textOf(pc)?.[i])),
            );
            return false;
          case 'AggStep':
          case 'AggStep1':
            if (textOf(pc) !== 'count' || o.p5) unread(pc, 'only count(*) is read');
            write(p3, b.add(read(p3), constant(1n)));
            return false;

          // cursors
          case 'OpenPseudo':
            return false;
          case 'OpenRead':
          case 'OpenEphemeral':
          case 'OpenAutoindex':
            b.open({ on: c });
            return false;
          case 'NullRow':
            if (c && c.kind !== 'set') unread(pc, 'an outer join');
            return false;
          case 'Column':
            write(p3, c ? b.column({ on: c, at: p2 }) : read(content.get(p1) + '.' + p2));
            return false;
          case 'Rowid':
            write(p2, b.column({ on: c, at: (c as TableCursor).rowid ?? c.order.indexOf(-1) }));
            return false;
          case 'IdxRowid':
            write(p2, b.column({ on: c, at: c.order.length - 1 }));
            return false;
          case 'RowData':
            writeRow(
              p2,
              c.order.map((_, at) => b.column({ on: c, at })),
            );
            return false;
          case 'DeferredSeek': {
            const table = on.get(p3) as TableCursor;
            table.follows = c as TableCursor;
            b.follow({ on: table, from: c });
            return false;
          }
          case 'IdxInsert':
            b.insert(record(p2, pc) as V, { on: c });
            return false;
          case 'Insert':
            if (c.kind !== 'list') unread(pc);
            b.insert(record(p2, pc) as V, { on: c });
            return false;
          case 'Delete':
            if (c.kind !== 'list') unread(pc);
            b.drop({ on: c });
            return false;
          case 'ResultRow':
            b.row(...registers(p1, p2).map(read));
            return false;
          case 'Rewind':
            return ask('rewind', [], pc + 1, p2, { on: c });
          case 'Next':
            return ask('next', [], p2, pc + 1, { on: c });
          case 'SeekGE': {
            const test = ops[pc + 1];
            if (test.op !== 'IdxGT' || test.p1 !== p1 || test.p3 !== p3 || countOf(pc + 1) !== countOf(pc))
              unread(pc, 'a range of keys');
            return ask('seek', registers(p3, countOf(pc)).map(read), pc + 1, p2, { on: c });
          }
          case 'IdxGT':
            return ask('match', registers(p3, countOf(pc)).map(read), pc + 1, p2, { on: c });
          case 'SeekRowid':
          case 'NotExists':
            return ask('find', [typed(read(p3), 'D')], pc + 1, p2, { on: c }); // it converts the key itself
          case 'Found':
          case 'NotFound': {
            const n = countOf(pc);
            const key = n ? registers(p3, n).map(read) : record(p3, pc).args;
            return op === 'Found' ? ask('has', key, p2, pc + 1, { on: c }) : ask('has', key, pc + 1, p2, { on: c });
          }

          // comparisons
          case 'IsNull':
            return ask('same', [read(p1), constant(null)], p2, pc + 1);
          case 'NotNull':
            return ask('same', [read(p1), constant(null)], pc + 1, p2);
          case 'Eq':
          case 'Ne': {
            if (o.p4) unread(pc, 'a collation of its own');
            const to = String.fromCharCode(o.p5 & 0x47);
            const pair = [read(p1), read(p3)].map(v => typed(v, to));
            const unknown = o.p5 & 0x10 ? p2 : pc + 1;
            if (!(o.p5 & 0x80))
              for (const v of pair) {
                // NULL is not equal to anything here
                const go = ssa.adopt(b.block() as Block) as Block;
                b.branch('same', [v as V, constant(null)], [state(unknown, known), go.to()]);
                ssa.edgesOut();
                b.at(go);
                ssa.seal(go);
              }
            return op === 'Eq' ? ask('same', pair, p2, pc + 1) : ask('same', pair, pc + 1, p2);
          }
          default:
            return unread(pc);
        }
      }
    });
    return m;
  }
}
