// The CTK implementation: custom Pulse IR + standard SSA/CFG passes + a
// provenance-preserving lowering into trusted mid. No mid data is read from IPC.
// This adapter targets the repository APIs at the inspected main tree.
import { tk } from '@go-go-golems/compiler-toolkit';
import { Mid, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { OPS, MID_OP, evalOp } from './model.mjs';
import { verify, requireVerified } from './verify.mjs';
import { markCompiled } from './compiled.mjs';
import { acyclicTypedSSA } from './ctk-validation.mjs';
export const PulseType = tk.attr('pulse.type', { follows: 'replace' });
const typeMember = tk.fragment('pulse-type').op({ get type() { return PulseType.get(this); } });
export const Pulse = tk.ir('pulse').use(tk.frag.edges, typeMember);
for (const [op, sig] of Object.entries(OPS))
    Pulse.op(`p.${op}`, { args: 2, type: sig[2], eval: ([a, b]) => evalOp(op, a, b) });
Pulse.op('p.const', { attrs: { ty: 'str', value: 'num' }, type: v => v.attrs.ty, eval: (_, { value }) => value });
Pulse.op('p.read', { args: 1, attrs: { region: 'str', ty: 'str' }, type: v => v.attrs.ty, effect: 'read', eval: ([i], { region }, ctx) => ctx.read(region, i) });
Pulse.op('p.write', { args: 2, attrs: { region: 'str' }, result: false, effect: 'write', eval: ([i, x], { region }, ctx) => ctx.write(region, i, x) });
Pulse.op('p.call', { args: '*', attrs: { callee: 'str', ty: 'str' }, type: v => v.attrs.ty, effect: 'call', eval: (args, { callee }, ctx) => ctx.invoke(callee, args) });
Pulse.op('p.repeat', { args: '*', attrs: { callee: 'str', count: 'int', ty: 'str' }, type: v => v.attrs.ty, effect: 'call', eval: ([acc, ...caps], { callee, count }, ctx) => { for (let i = 0; i < count; i++)
        acc = ctx.invoke(callee, [i, acc, ...caps]); return acc; } });
const graphCheck = acyclicTypedSSA(tk, {name:'pulse-ssa'});
const nameAndType = (v, id, type) => { PulseType.set(v, type); return v.named(id); };
// Only a branded, frozen result of the Pulse wire verifier can construct a graph.
export function buildPulse(v) {
    requireVerified(v);
    const mod = Pulse.module(), fns = new Map(v.program.functions.map(f => [f.name, f])), regions = new Map(v.regions.map(r => [r.name, r]));
    for (const f of v.program.functions) {
        const fn = mod.fn(f.name, f.params.map(p => p.id), (b, ...ps) => {
            ps.forEach((p, i) => PulseType.set(p, f.params[i].type));
            const blocks = new Map([[f.blocks[0].name, b.fn.entry]]), args = new Map();
            for (const x of f.blocks.slice(1))
                blocks.set(x.name, b.block(x.name));
            for (const x of f.blocks) {
                const ps = b.params(blocks.get(x.name), x.params.length);
                args.set(x.name, ps.map((p, i) => nameAndType(p, x.params[i].id, x.params[i].type)));
            }
            for (const x of f.blocks) {
                b.at(blocks.get(x.name));
                const env = new Map(f.params.map((p, i) => [p.id, ps[i]]));
                x.params.forEach((p, i) => env.set(p.id, args.get(x.name)[i]));
                const get = id => env.get(id), to = e => blocks.get(e.to).to(...e.args.map(get));
                for (const [index, i] of x.ops.entries()) {
                    b.loc(f.name + "/" + x.name + "/" + index, i.op);
                    let q, t;
                    if (Object.hasOwn(OPS, i.op)) {
                        t = OPS[i.op][2];
                        q = b[`p.${i.op}`](...i.args.map(get));
                    }
                    else if (i.op === 'const') {
                        t = i.type;
                        q = b['p.const']({ ty: t, value: i.value });
                    }
                    else if (i.op === 'read') {
                        t = regions.get(i.region).type;
                        q = b['p.read'](get(i.index), { region: i.region, ty: t });
                    }
                    else if (i.op === 'write') {
                        b['p.write'](get(i.index), get(i.value), { region: i.region });
                    }
                    else if (i.op === 'call') {
                        t = fns.get(i.fn).result;
                        q = b['p.call'](...i.args.map(get), { callee: i.fn, ty: t });
                    }
                    else if (i.op === 'repeat') {
                        t = fns.get(i.fn).result;
                        q = b['p.repeat'](get(i.init), ...i.captures.map(get), { callee: i.fn, count: i.count, ty: t });
                    }
                    if (q)
                        env.set(i.id, nameAndType(q, i.id, t));
                }
                b.loc(f.name + "/" + x.name + "/term", x.term.op);
                const t = x.term;
                if (t.op === 'ret')
                    b.ret(...t.args.map(get));
                else if (t.op === 'jump')
                    b.jump(to(t.edge));
                else
                    b.br(get(t.cond), to(t.yes), to(t.no));
            }
        }, { entry: f.blocks[0].name });
        Object.assign(fn.meta, { params: f.params.map(p => p.type), results: f.result === 'unit' ? [] : [f.result] });
    }
    mod.apply(graphCheck);
    return mod;
}
const midType = t => t === 'f32' ? 'f32' : 'i32';
const bits = x => { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, x, true); return d.getUint32(0, true); };
function shellFor(v) {
    const fs = v.program.functions, types = fs.map(f => ({ params: f.params.map(p => midType(p.type)), results: f.result === 'unit' ? [] : [midType(f.result)] }));
    return { types, imports: [], funcs: fs.map((_, i) => i), tables: [], mems: [{ limits: { min: 1, max: 1 } }], globals: [], tags: [], exports: [{ name: 'memory', kind: 'memory', index: 0 }, { name: 'process', kind: 'func', index: fs.findIndex(f => f.name === 'process') }], start: null, elems: [], dataCount: null, codes: [], datas: [], names: new Map(), customs: [] };
}
export function lowerToMid(v) {
    requireVerified(v);
    // Build the validated graph internally: callers cannot mutate it between
    // verification and lowering. A separately returned inspection graph is inert.
    const source = buildPulse(v), regions = new Map(v.regions.map(r => [r.name, r])), idx = new Map(v.program.functions.map((f, i) => [f.name, i]));
    const lowering = tk.lower(Pulse, Mid, 'pulse-to-mid');
    let serial = 0;
    for (const op of Object.keys(OPS))
        lowering.op(`p.${op}`, (_v, b, args) => b[MID_OP[op]](...args));
    lowering.op('p.const', (v, b) => v.attrs.ty === 'f32' ? b['f32.const'](bits(v.attrs.value)) : b['i32.const'](v.attrs.value | 0));
    const addr = (b, r, i) => b['i32.add'](b['i32.const'](r.base), b['i32.mul'](i, b['i32.const'](4)));
    lowering.op('p.read', (v, b, [i]) => { const r = regions.get(v.attrs.region); return b[`${midType(r.type)}.load`](addr(b, r, i), { offset: 0, align: 2 }); });
    lowering.op('p.write', (v, b, [i, x]) => { const r = regions.get(v.attrs.region); b[`${midType(r.type)}.store`](addr(b, r, i), x, { offset: 0, align: 2 }); });
    lowering.op('p.call', (v, b, args) => b.call(...args, { func: idx.get(v.attrs.callee), ty: midType(v.attrs.ty) }));
    lowering.op('p.repeat', (v, b, [init, ...caps]) => {
        const tag = serial++, head = b.block(`$repeat${tag}`), exit = b.block(`$end${tag}`), ty = midType(v.attrs.ty);
        const [i, acc] = typedParams(b, head, ['i32', ty]);
        const [result] = typedParams(b, exit, [ty]);
        const zero = b['i32.const'](0), one = b['i32.const'](1), n = b['i32.const'](v.attrs.count);
        b.jump(head.to(zero, init));
        b.at(head);
        const next = b.call(i, acc, ...caps, { func: idx.get(v.attrs.callee), ty });
        const i1 = b['i32.add'](i, one), more = b['i32.lt_u'](i1, n);
        b.br(more, head.to(i1, next), exit.to(next));
        b.at(exit);
        return result;
    });
    // The generic lowerer carries the source provenance; its legacy cfg fallback
    // is for phi-style branches, so give explicit cases for the edges fragment.
    lowering.op('arg', (v, b, _a, bmap) => typedParams(b, bmap.get(v.block), [midType(v.type)])[0]);
    lowering.op('jump', (v, b, args, bmap) => { b.jump(bmap.get(v.edges[0].block).to(...args)); });
    lowering.op('br', (v, b, args, bmap) => { const [yes, no] = v.edges; const n = yes.args.length; b.br(args[0], bmap.get(yes.block).to(...args.slice(1, 1 + n)), bmap.get(no.block).to(...args.slice(1 + n))); });
    lowering.op('ret', (_v, b, args) => { b.ret(...args); });
    const ir = lowering.run(source), shell = shellFor(v);
    Object.assign(ir.meta, { fnNames: v.program.functions.map(f => f.name), funcTypes: shell.types, types: shell.types, imports: 0, globals: [], tables: [], tags: [] });
    for (const f of ir.fns) {
        const i = idx.get(f.name);
        Object.assign(f.meta, { index: i, params: shell.types[i].params, results: shell.types[i].results, locals: [] });
    }
    ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
    return { ir, shell, source };
}
export function compileCTK(v) {
    const { ir, shell, source } = lowerToMid(v);
    // No optional optimization pipeline yet: less trusted surface for the experiment.
    const emitted = emitModule(shell, ir.clone(), { keepOrigins: true });
    const bytes = encode(emitted.module);
    const module = markCompiled(v, new WebAssembly.Module(bytes));
    return { bytes, module, source, mid: ir, emitted };
}
export function installCTK(wire) { const verified = verify(wire); return { verified, ...compileCTK(verified) }; }
