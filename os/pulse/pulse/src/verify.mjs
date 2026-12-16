import { PROFILE, OPS, decode, deepFreeze, operands, edges, fail } from './model.mjs';
import { unique, dag, full, literal, u, join, transfer, plus, times } from './analysis.mjs';
const verified = new WeakSet();
export function requireVerified(v) { if (!verified.has(v))
    fail('authority', 'expected a locally verified Pulse module'); return v; }
export function verify(text) {
    const p = decode(text);
    const structural = message => fail('structure', message);
    const regions = new Map([
        ['input', { name: 'input', type: 'f32', length: PROFILE.frames, base: 0, mode: 'r' }],
        ['output', { name: 'output', type: 'f32', length: PROFILE.frames, base: PROFILE.frames * 4, mode: 'w' }],
    ]);
    let end = PROFILE.frames * 8;
    for (const s of p.state) {
        if (regions.has(s.name))
            fail('authority', `duplicate or reserved region ${s.name}`);
        regions.set(s.name, { ...s, base: end, mode: 'rw' });
        end += s.length * 4;
    }
    if (end - PROFILE.frames * 8 > PROFILE.maxStateBytes)
        fail('budget', 'state size limit');
    const fns = unique(p.functions, f => f.name, 'function', structural);
    const entry = fns.get('process');
    if (!entry || entry.params.length || entry.result !== 'unit')
        fail('type', 'process must be () -> unit');
    const calls = f => f.blocks.flatMap(b => b.ops.filter(x => x.op === 'repeat' || x.op === 'call').map(x => x.fn));
    const fOrder = dag(fns, ['process'], calls, 'call graph', structural);
    const graphs = new Map();
    const typeOf = (env, id, where) => { if (!env.has(id))
        fail('ssa', `${where}: undefined or non-local ${id}; pass values via block parameters`); return env.get(id); };
    const expect = (env, id, t, w) => { const actual = typeOf(env, id, w); if (actual !== t)
        fail('type', `${w}: ${id} is ${actual}, expected ${t}`); };
    const signature = (g, ts, result, w) => { if (g.params.length !== ts.length || g.params.some((p, i) => p.type !== ts[i]) || g.result !== result)
        fail('type', `${w}: invalid signature of ${g.name}`); };
    // Structural/type checks are independent of dataflow. All blocks and functions are checked.
    for (const f of p.functions) {
        if (f.name !== 'process' && f.result === 'unit')
            fail('type', `${f.name}: helpers must return one scalar`);
        const blocks = unique(f.blocks, b => b.name, f.name, structural);
        if (!f.blocks.length || f.blocks[0].params.length)
            fail('structure', `${f.name}: missing entry or entry has block parameters`);
        const order = dag(blocks, [f.blocks[0].name], b => edges(b.term).map(e => e.to), `${f.name} CFG`, structural);
        graphs.set(f.name, { blocks, order });
        const ids = new Set();
        const claim = (id, w) => { if (ids.has(id))
            fail('ssa', `${w}: duplicate definition ${id}`); ids.add(id); };
        for (const a of f.params)
            claim(a.id, f.name);
        for (const b of f.blocks) {
            const w = `${f.name}/${b.name}`;
            const env = new Map(f.params.map(a => [a.id, a.type]));
            for (const a of b.params) {
                claim(a.id, w);
                env.set(a.id, a.type);
            }
            for (const x of b.ops) {
                let t;
                for (const id of operands(x))
                    typeOf(env, id, w);
                if (Object.hasOwn(OPS, x.op)) {
                    const [a, c, r] = OPS[x.op];
                    expect(env, x.args[0], a, w);
                    expect(env, x.args[1], c, w);
                    t = r;
                }
                else if (x.op === 'const')
                    t = x.type;
                else if (x.op === 'read' || x.op === 'write') {
                    const r = regions.get(x.region);
                    if (!r || !r.mode.includes(x.op === 'read' ? 'r' : 'w'))
                        fail('authority', `${w}: ${x.op} forbidden on ${x.region}`);
                    expect(env, x.index, 'u32', w);
                    if (x.op === 'read')
                        t = r.type;
                    else
                        expect(env, x.value, r.type, w);
                }
                else if (x.op === 'call') {
                    const g = fns.get(x.fn);
                    t = g.result;
                    if (t === 'unit')
                        fail('type', `${w}: cannot call unit function`);
                    signature(g, x.args.map(id => env.get(id)), t, w);
                }
                else if (x.op === 'repeat') {
                    t = env.get(x.init);
                    signature(fns.get(x.fn), ['u32', t, ...x.captures.map(id => env.get(id))], t, w);
                }
                else
                    fail('type', `internal unknown ${x.op}`);
                if (t !== undefined) {
                    claim(x.id, w);
                    env.set(x.id, t);
                }
            }
            const t = b.term;
            if (t.op === 'ret') {
                const n = f.result === 'unit' ? 0 : 1;
                if (t.args.length !== n)
                    fail('type', `${w}: return arity`);
                if (n)
                    expect(env, t.args[0], f.result, w);
            }
            if (t.op === 'br')
                expect(env, t.cond, 'bool', w);
            for (const e of edges(t)) {
                const target = blocks.get(e.to);
                if (target.params.length !== e.args.length)
                    fail('type', `${w}: edge arity`);
                target.params.forEach((a, i) => expect(env, e.args[i], a.type, w));
            }
        }
    }
    // Acyclic calls and CFGs: bottom-up, compositional, saturating worst-path work bound.
    const cap = PROFILE.maxWork + 1, costs = new Map();
    for (const id of [...fOrder].reverse()) {
        const { blocks, order } = graphs.get(id), bc = new Map();
        for (const name of [...order].reverse()) {
            const b = blocks.get(name);
            let c = 1; // terminator
            for (const x of b.ops) {
                let k = 1;
                if (x.op === 'call')
                    k = plus(1, costs.get(x.fn), cap);
                if (x.op === 'repeat')
                    k = plus(2, times(x.count, plus(4, costs.get(x.fn), cap), cap), cap);
                c = plus(c, k, cap);
            }
            c = plus(c, Math.max(0, ...edges(b.term).map(e => bc.get(e.to))), cap);
            bc.set(name, c);
        }
        costs.set(id, bc.get(order[0]));
    }
    const work = costs.get('process');
    if (work > PROFILE.maxWork)
        fail('budget', `worst-path work exceeds ${PROFILE.maxWork}`);
    // Context-sensitive interval analysis. The repeat accumulator is deliberately top:
    // the body must be safe on every iteration, not just on the first one.
    let steps = 0;
    const accesses = new Map();
    const tick = () => { if (++steps > PROFILE.maxAnalysisSteps)
        fail('budget', 'abstract interpretation limit'); };
    function analyze(f, args) {
        tick();
        const { blocks, order } = graphs.get(f.name), incoming = new Map(), formals = new Map(f.params.map((a, i) => [a.id, args[i]]));
        let result;
        for (const name of order) {
            tick();
            const b = blocks.get(name), w = `${f.name}/${name}`, env = new Map(formals), defs = new Map();
            const facts = incoming.get(name) ?? [];
            b.params.forEach((a, i) => env.set(a.id, facts[i] ?? full(a.type)));
            for (let j = 0; j < b.ops.length; j++) {
                tick();
                const x = b.ops[j];
                let r;
                if (Object.hasOwn(OPS, x.op))
                    r = transfer(x.op, env.get(x.args[0]), env.get(x.args[1]), OPS[x.op][2]);
                else if (x.op === 'const')
                    r = literal(x.type, x.value);
                else if (x.op === 'read' || x.op === 'write') {
                    const region = regions.get(x.region), ix = env.get(x.index);
                    if (ix.lo < 0 || ix.hi >= region.length)
                        fail('bounds', `${w}: ${x.op} ${region.name}[${ix.lo}..${ix.hi}] outside [0,${region.length})`);
                    const key = `${w}/${j}`, prev = accesses.get(key);
                    accesses.set(key, { at: key, op: x.op, region: x.region, lo: Math.min(prev?.lo ?? ix.lo, ix.lo), hi: Math.max(prev?.hi ?? ix.hi, ix.hi), length: region.length });
                    if (x.op === 'read')
                        r = full(region.type);
                }
                else if (x.op === 'call')
                    r = analyze(fns.get(x.fn), x.args.map(id => env.get(id)));
                else if (x.op === 'repeat')
                    r = analyze(fns.get(x.fn), [u(0, x.count - 1), full(env.get(x.init).type), ...x.captures.map(id => env.get(id))]);
                if (r) {
                    env.set(x.id, r);
                    defs.set(x.id, x);
                }
            }
            const t = b.term;
            if (t.op === 'ret' && t.args.length)
                result = join(result, env.get(t.args[0]));
            for (const [idx, e] of edges(t).entries()) {
                const out = new Map(env);
                // Refine only unsigned comparisons; no speculative assumptions about floating point.
                if (t.op === 'br') {
                    const d = defs.get(t.cond);
                    if (d?.op === 'ult') {
                        const [aId, bId] = d.args, a = env.get(aId), c = env.get(bId);
                        if (aId !== bId && idx === 0 && a.lo < c.hi) {
                            out.set(aId, u(a.lo, Math.min(a.hi, c.hi - 1)));
                            out.set(bId, u(Math.max(c.lo, a.lo + 1), c.hi));
                        }
                        if (aId !== bId && idx === 1 && a.hi >= c.lo) {
                            out.set(aId, u(Math.max(a.lo, c.lo), a.hi));
                            out.set(bId, u(c.lo, Math.min(c.hi, a.hi)));
                        }
                    }
                }
                const prev = incoming.get(e.to) ?? [];
                incoming.set(e.to, e.args.map((id, i) => join(prev[i], out.get(id))));
            }
        }
        return result ?? full(f.result);
    }
    analyze(entry, []);
    const v = deepFreeze({ program: p, regions: [...regions.values()], stateBytes: end - PROFILE.frames * 8, memoryBytes: 65536, work, analysisSteps: steps, accesses: [...accesses.values()], orders: Object.fromEntries([...graphs].map(([k, g]) => [k, g.order])) });
    verified.add(v);
    return v;
}
