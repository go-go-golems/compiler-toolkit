// A dependency graph per for-in snapshot. TJS retains the control flow, effects,
// exceptions and resume points. Project edits only at their original operations.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { allowsReturningCall, keyedBailout, preservesFieldLayout } from './maps.ts';
import type { TjsIR } from './tjs.ts';

type V = AnyValue;
const Iteration = tk.ir('property-iteration').use(tk.frag.cfg)
  .op('snapshot', { args: 1, effect: 'call' })
  .op('own_keys', { args: 1, effect: 'call' })
  .op('length', { args: 1, effect: 'call' })
  .op('next', { args: 3, effect: 'call' })
  .op('lookup_call', { args: 1, effect: 'call' })
  .op('invoke', { args: 4, effect: 'call' })
  .op('check_own', { args: 5, effect: 'call' })
  .op('stable_own', { args: 6, effect: 'call' })
  .op('read', { args: 2, effect: 'call' })
  .op('indexed', { args: 3, effect: 'call' });

const enumerate = tk.pass('iteration-keys').rules(
  tk.rules('iteration', Iteration).rule('empty-parent')
    .match('snapshot(r)').to(({ r }, b) => b.own_keys(r)),
);
const indexed = tk.pass('iteration-read').rules(
  tk.rules('iteration', Iteration).rule('same-receiver')
    .match('read(r, k@next(r, i, s))').to(({ r, k, i }, b) => b.indexed(r, k, i)),
);
const ownership = tk.pass('iteration-ownership').rules(
  tk.rules('iteration', Iteration).rule('builtin-call-candidate')
    .match('invoke(g@lookup_call(f), f, r, k@next(r, i, s))')
    .to(({ g, f, r, k, i }, b) => b.check_own(g, f, r, k, i)),
);
// Only a next key tied to our validated producer can use map identity in
// place of the full descriptor search. External lists retain the checked hint.
const stable = tk.pass('iteration-layout').rules(
  tk.rules('iteration', Iteration).rule('snapshot-map')
    .match('check_own(g, f, r, k@next(r, i, s@own_keys(base)), i)')
    .to(({ g, f, r, k, i, s }, b) => b.stable_own(g, f, r, k, i, s)),
);

const call = (v: V, name: string) => v.kind === 'runtime_call' && v.attrs.builtin === name;
const read = (v: V) => call(v, 'JSGetKeyed') || v.kind === 'keyed_load';
const invokes = (v: V, key: V) => v.kind === 'call_js' && v.args.length === 4 && v.arg(3) === key &&
  v.arg(0).kind === 'named_load' && v.arg(0).attrs.key === 'call' && v.arg(0).arg(0) === v.arg(1);
// The checked read only uses this equivalence as a hint. A primitive
// receiver still takes the generic path, even if ToObject boxed it.
const unbox = (v: V) => call(v, 'ToObject') ? v.arg(0) : v;

// A snapshot can travel through ordinary block arguments and through a
// bailout's implicit edge. Refuse an escape (including an OSR call) unless
// every reachable consumer can take either the old array or a saved map.
function snapshotUsers(list: V): Set<V> | undefined {
  const users = new Set<V>();
  const pending = new Set([list]);
  for (const value of pending) for (const use of new Set(value.uses as V[])) {
    if (call(use, 'ForInLength') || (call(use, 'ForInNext') && use.arg(2) === value &&
        use.arg(0) !== value && use.arg(1) !== value)) {
      users.add(use);
    } else if (use.kind === 'bailout_state') {
      const resume = use.fn.block(use.attrs.to);
      use.args.forEach((v, i) => { if (v === value) pending.add(resume.params[i]); });
    } else if (use.edges?.length && !use.own?.includes(value)) {
      for (const edge of use.edges) edge.args.forEach((v: V, i: number) => {
        if (v === value) pending.add(edge.block.params[i]);
      });
    } else return;
  }
  return users;
}

// Find a dominating check on a straight-line path, including single-entry
// successors of branches. Never reuse a successful boolean as evidence. The
// field operand itself is the hole whenever the slow call may have executed.
function availableField(site: V, resumes: Set<string>): V | undefined {
  let block = site.block as Block<any>;
  const seen = new Set<Block<any>>();
  while (!seen.has(block)) {
    seen.add(block);
    const ops = block.values() as V[];
    const end = block === site.block ? ops.indexOf(site) : ops.length;
    for (let i = end - 1; i >= 0; i--) {
      const v = ops[i];
      if (v.kind === 'guarded_own_call' && v.arg(2) === site.arg(0) && v.arg(3) === site.arg(1)) return v.arg(4);
      if (!preservesFieldLayout(v)) return;
    }
    // Resume edges are implicit, so a single explicit predecessor alone
    // cannot establish dominance at a generic entry.
    if (block.preds.length !== 1 || resumes.has(block.name)) return;
    block = block.preds[0];
  }
}

function extract(list: V, own: boolean) {
  // A resume block can receive a list as an argument. It can still use a
  // checked read without knowing which enumeration originally supplied it.
  const lengths = (list.uses as V[]).filter(v => call(v, 'ForInLength'));
  const keys = (list.uses as V[]).filter(v => call(v, 'ForInNext') && v.args[2] === list);
  const inputs = new Set<V>([own ? list.arg(0) : list]);
  const consumers = new Map<V, V[]>();
  for (const key of keys) {
    inputs.add(unbox(key.arg(0))).add(key.arg(1));
    const sites = [...new Set(key.uses as V[])].filter(v => (read(v) && v.args[1] === key) || invokes(v, key));
    for (const site of sites) {
      if (read(site)) inputs.add(site.arg(0));
      else inputs.add(site.arg(1)).add(site.arg(2));
    }
    consumers.set(key, sites);
  }

  const params = [...inputs];
  const anchors: V[] = [];
  const graph = Iteration.module().fn('iteration', params.map(() => null), (b, ...args) => {
    const value = new Map(params.map((p, i) => [p, args[i]]));
    const anchor = (v: V) => { anchors.push(v); b.origin(v); };
    let snapshot: ValueOf<typeof Iteration>;
    if (own) {
      anchor(list);
      snapshot = b.snapshot(value.get(list.arg(0))!);
    } else snapshot = value.get(list)!;
    for (const length of lengths) {
      anchor(length);
      b.length(snapshot);
    }
    for (const [key, sites] of consumers) {
      anchor(key);
      const k = b.next(value.get(unbox(key.arg(0)))!, value.get(key.arg(1))!, snapshot);
      for (const site of sites) {
        if (read(site)) {
          anchor(site);
          b.read(value.get(site.arg(0))!, k);
        } else {
          const f = value.get(site.arg(1))!;
          anchor(site.arg(0));
          const g = b.lookup_call(f);
          anchor(site);
          b.invoke(g, f, value.get(site.arg(2))!, k);
        }
      }
    }
    b.ret(snapshot);
  });
  return { graph, anchors, params };
}

function selectSnapshot(list: V, migrate: Set<V>, resumes: Set<string>): number {
  const users = call(list, 'ForInEnumerate') && allowsReturningCall(list) ? snapshotUsers(list) : undefined;
  const { graph, anchors, params } = extract(list, !!users);
  graph.apply(enumerate).apply(ownership).apply(indexed).apply(stable).apply(tk.std.verifySSA);

  // Check the one-to-one projection and the exact operand identities before
  // changing TJS. Graph order alone is never evidence of execution order.
  const ops = graph.values();
  const original = new Map<V, V>(graph.params.map((p, i) => [p, params[i]]));
  const edits: (() => void)[] = [];
  const reads: { site: V; position: V; state?: V }[] = [];
  const ret = ops[anchors.length];
  if (ops.length !== anchors.length + 1 || ret.kind !== 'ret') throw new Error('invalid iteration region');
  for (const [i, site] of anchors.entries()) {
    const op = ops[i];
    const args = op.args.map(v => original.get(v));
    original.set(op, site);
    if (op.kind === 'own_keys' && site === list && args[0] === list.arg(0)) {
      edits.push(() => site.setAttr('builtin', 'SSREnumerate'));
      continue;
    }
    if (op.kind === 'length' && call(site, 'ForInLength') && args[0] === list) continue;
    if (op.kind === 'next' && call(site, 'ForInNext') &&
        args[0] === unbox(site.arg(0)) && args[1] === site.arg(1) && args[2] === list) continue;
    if (op.kind === 'lookup_call' && site.kind === 'named_load' && site.arg(0) === args[0]) continue;
    if (site.kind === 'call_js') {
      const [method, fn, receiver, key, position, saved] = args;
      if (!key || !invokes(site, key) || method !== site.arg(0) || fn !== site.arg(1) || receiver !== site.arg(2))
        throw new Error('invalid iteration invocation');
      if (op.kind === 'invoke') continue;
      const dense = op.kind === 'stable_own';
      if (dense && (!users || saved !== list || key.arg(2) !== list))
        throw new Error('invalid iteration layout proof');
      if ((!dense && op.kind !== 'check_own') || !position || position !== key.arg(1) || unbox(key.arg(0)) !== receiver)
        throw new Error('invalid iteration ownership proof');
      edits.push(() => site.replaceWith(b => {
        if (site.loc) b.loc(site.loc.where, site.loc.text);
        const field = b.iteration_guard(...site.args, position, ...(dense ? [list] : []));
        return b.guarded_own_call(...site.args, field);
      }));
    } else if (read(site)) {
      const [receiver, key, position] = args;
      if (!key || receiver !== site.arg(0) || key !== site.arg(1)) throw new Error('invalid iteration read');
      if (op.kind === 'read') continue;
      if (op.kind !== 'indexed' || !position || receiver !== unbox(key.arg(0)) || position !== key.arg(1))
        throw new Error('invalid iteration index');
      const state = keyedBailout(site);
      if (!state && !allowsReturningCall(site)) continue;
      reads.push({ site, position, state });
    } else throw new Error('invalid iteration projection at ' + site.ref);
  }
  if (original.get(ret.arg(0)) !== list) throw new Error('invalid iteration snapshot');
  if (users) for (const user of users) migrate.add(user);
  for (const edit of edits) edit();
  // Calls have been projected. Now inspect the actual TJS paths to reads.
  for (const { site, position, state } of reads) {
    const shared = availableField(site, resumes);
    site.replaceWith(b => {
      if (site.loc) b.loc(site.loc.where, site.loc.text);
      const field = shared ?? b.runtime_call(site.arg(0), site.arg(1), position, { builtin: 'IterationField' });
      return b.iteration_load(site.arg(0), site.arg(1), field, ...(state ? [state] : []), { bail: state ? 1 : 0 });
    });
  }
  return edits.length + reads.length;
}

export function selectIteration(tjs: ModuleOf<TjsIR>): number {
  let selected = 0;
  for (const f of tjs.fns) {
    const lists = new Set<V>();
    const resumes = new Set<string>();
    for (const v of f.values() as V[]) {
      if (v.kind === 'bailout_state') resumes.add(v.attrs.to);
      if (call(v, 'ForInEnumerate')) lists.add(v);
      if (call(v, 'ForInNext')) lists.add(v.arg(2));
    }
    const migrate = new Set<V>();
    for (const list of lists) if (selectSnapshot(list, migrate, resumes)) selected++;
    // Multiple producers can reach the same consumer through a join.
    for (const v of migrate) v.setAttr('builtin', call(v, 'ForInLength') ? 'IterationLength' : 'IterationNext');
  }
  return selected;
}
