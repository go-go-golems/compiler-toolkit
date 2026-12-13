// CTK-JS-037. Extract a chain of guarded, pure equality tests. The local
// graph names literal identities and original exits. It never owns a frame.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { TjsIR } from './tjs.ts';
import type { Rt } from './rtq/lib.ts';
import type { Image } from './image.ts';

const Dispatch = tk.ir('literal-dispatch').use(tk.frag.cfg)
  .op('arm', { args: 1, attrs: { address: 'int', exit: 'int' } })
  .op('choose', { args: '*' });

type Edge = { block: Block<any>; args: AnyValue[] };
type Arm = { test: AnyValue; literal: string; hit: Edge };

// A protected comparison's boolean is tested only after the exception check.
// This continuation must carry no work or incoming state of its own.
function normalTest(end: AnyValue, test: AnyValue): AnyValue | undefined {
  if (end.kind === 'br') return end.own[0] === test ? end : undefined;
  if (end.kind !== 'catch_branch') return;
  const normal = end.edges[1] as Edge;
  const term = normal.block.terminator as AnyValue;
  if (normal.args.length || normal.block.preds.length !== 1 || normal.block.values().length !== 1 ||
      term?.kind !== 'br' || term.own[0] !== test) return;
  return term;
}

// No side entries or external uses may survive when we bypass a block.
function chain(head: AnyValue, generic = false): { arms: Arm[]; miss: Edge; subject: AnyValue } | undefined {
  const first = head.own[0];
  const kind = generic ? 'generic_compare' : 'string_identity';
  if (first.kind !== kind || (!generic && first.arg(0).kind !== 'check_internalized_string')) return;
  if (generic) {
    const block = first.block!;
    const values = block.values() as AnyValue[];
    const end = block.terminator as AnyValue;
    if (first.uses.length !== 1 || values[values.length - 2] !== first || normalTest(end, first) !== head) return;
    // Moving a catch_branch away from a prior throwing effect would lose its
    // handler. The translator already terminates each such effect separately.
    if (end.kind === 'catch_branch' && values.slice(0, -2).some(v => v.spec.effect)) return;
  }
  const subject = first.arg(0);
  const arms: Arm[] = [];
  const seen = new Set<string>();
  let term = head;
  for (;;) {
    const test = term.own[0];
    if (test.kind !== kind || (generic && test.attrs.operator !== 'strict_eq') || test.arg(0) !== subject || test.arg(1).kind !== 'string_constant') return;
    const literal = test.arg(1).attrs.value as string;
    if (seen.has(literal)) return;
    seen.add(literal);
    const [hit, miss] = term.edges as Edge[];
    if (hit.args.length || miss.args.length) return;
    arms.push({ test, literal, hit });
    const next = miss.block;
    const values = next.values() as AnyValue[];
    const branch = values.length === 3 && (generic || values[2].kind === 'br') ? normalTest(values[2], values[1]) : undefined;
    if (!branch || next.preds.length !== 1 || next === first.block ||
        values[0].kind !== 'string_constant' || values[0].uses.length !== 1 ||
        values[1].kind !== kind || values[1].arg(1) !== values[0] ||
        values[1].arg(0) !== subject || values[1].uses.length !== 1) {
      // A local guard must be shared by at least two comparisons.
      if (generic) return arms.length > 1 ? { arms, miss, subject } : undefined;
      // Balanced partitions need ceil(log2(n)) decisions plus leaf equality.
      return Math.ceil(Math.log2(arms.length)) + 1 < arms.length ? { arms, miss, subject } : undefined;
    }
    term = branch;
  }
}

// Strict equality of already evaluated operands cannot invoke JavaScript. Preserve the old chain as the returning, content-based fallback.
export function guardLiteralChains(tjs: ModuleOf<TjsIR>): number {
  let selected = 0;
  for (const f of tjs.fns) {
    if (!(f.values() as AnyValue[]).some(v => v.kind === 'catch_branch')) continue;
    const covered = new Set<AnyValue>();
    for (const head of f.values('br') as AnyValue[]) {
      if (covered.has(head.own[0])) continue;
      const group = chain(head, true);
      if (!group) continue;
      const { arms, miss, subject } = group;
      const first = arms[0].test;
      const home = first.block!;
      const end = home.terminator!;
      const slow = f.addBlock(home.name + '.content', { after: home });
      first.moveTo(slow);
      // Preserve both successor argument lists. If protected, the normal
      // continuation still owns the original boolean branch.
      end.moveTo(slow);
      const b = f.builder(home) as AnyBuilder;
      const fast = arms.map(({ test }) => f.addBlock('literal' + test.id, { before: slow }));
      b.origin(first);
      if (first.loc) b.loc(first.loc.where, first.loc.text);
      b.branch('branch_internalized', [subject], [fast[0].to(), slow.to()]);
      for (const [i, { test, literal, hit }] of arms.entries()) {
        covered.add(test);
        b.at(fast[i]);
        b.origin(test);
        b.loc(test.loc?.where ?? null, test.loc?.text);
        const eq = b.string_identity(subject, b.string_constant({ value: literal }));
        b.br(eq, hit.block.to(), (fast[i + 1] ?? miss.block).to());
      }
      selected++;
    }
  }
  return selected;
}

export function emitDispatch(head: AnyValue, rt: Rt, image: Image, of: (v: AnyValue) => AnyValue,
    edge: (e: Edge) => unknown, covered: Set<AnyValue>): boolean {
  if (covered.has(head.own[0])) return false;
  const group = chain(head);
  if (!group) return false;
  const { arms, subject, miss } = group;
  const region = Dispatch.module().fn('choose', ['checked'], (b, checked) => {
    const cases = arms.map(({ test, literal }, exit) => {
      b.origin(test);
      return b.arm(checked, { address: image.string(literal), exit });
    });
    b.ret(b.choose(...cases));
  });
  region.apply(tk.std.verifySSA);
  const ordered = region.values('arm').sort((a, b) => a.attrs.address - b.attrs.address);
  const exits = new Set<number>();
  for (const arm of ordered) {
    const { exit, address } = arm.attrs;
    if (arm.arg(0) !== region.params[0] || exits.has(exit) || image.string(arms[exit].literal) !== address)
      throw new Error('invalid string dispatch arm');
    exits.add(exit);
    covered.add(arms[exit].test);
  }
  if (exits.size !== arms.length) throw new Error('incomplete string dispatch');
  const b = rt.b;
  const x = of(subject);
  const emit = (lo: number, hi: number): void => {
    const mid = (lo + hi) >>> 1;
    const { address, exit } = ordered[mid].attrs;
    const { test, hit } = arms[exit];
    b.origin(test);
    if (test.loc) b.loc(test.loc.where, test.loc.text);
    const pivot = rt.taggedConst(address);
    if (hi - lo === 1) {
      b.br(rt.compareTagged('eq', x, pivot), edge(hit), edge(miss));
      return;
    }
    const left = b.block('dispatch_left'), right = b.block('dispatch_right');
    b.br(rt.compareTagged('lt_s', x, pivot), left.to(), right.to());
    b.at(left);
    emit(lo, mid);
    b.at(right);
    emit(mid, hi);
  };
  emit(0, ordered.length);
  return true;
}
