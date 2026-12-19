import { PROFILE, OPS, evalOp } from './model.mjs';
import { requireVerified } from './verify.mjs';
import { requireCompiled } from './compiled.mjs';
export function interpret(verified) {
    const v = requireVerified(verified), fns = new Map(v.program.functions.map(f => [f.name, f])), regions = new Map(v.regions.map(r => [r.name, r]));
    const buffer = new ArrayBuffer(v.memoryBytes), memory = new DataView(buffer);
    const input = new Float32Array(buffer, 0, PROFILE.frames), output = new Float32Array(buffer, PROFILE.frames * 4, PROFILE.frames);
    function address(name, i, mode) { const r = regions.get(name); if (!r || !r.mode.includes(mode) || !Number.isInteger(i) || i < 0 || i >= r.length)
        throw Error('Pulse reference bounds/authority trap'); return [r, r.base + 4 * i]; }
    function read(name, i) { const [r, a] = address(name, i, 'r'); return r.type === 'f32' ? memory.getFloat32(a, true) : memory.getUint32(a, true); }
    function write(name, i, x) { const [r, a] = address(name, i, 'w'); if (r.type === 'f32')
        memory.setFloat32(a, x, true);
    else
        memory.setUint32(a, x, true); }
    let fuel = 0;
    function tick() { if (--fuel < 0)
        throw Error('Pulse reference fuel exhausted'); }
    function invoke(name, args) {
        const f = fns.get(name), blocks = new Map(f.blocks.map(b => [b.name, b])), formals = new Map(f.params.map((p, i) => [p.id, args[i]]));
        let b = f.blocks[0], passed = [];
        for (;;) {
            const env = new Map(formals);
            b.params.forEach((p, i) => env.set(p.id, passed[i]));
            const get = id => env.get(id);
            for (const x of b.ops) {
                tick();
                let y;
                if (Object.hasOwn(OPS, x.op))
                    y = evalOp(x.op, ...x.args.map(get));
                else if (x.op === 'const')
                    y = x.value;
                else if (x.op === 'read')
                    y = read(x.region, get(x.index));
                else if (x.op === 'write')
                    write(x.region, get(x.index), get(x.value));
                else if (x.op === 'call')
                    y = invoke(x.fn, x.args.map(get));
                else if (x.op === 'repeat') {
                    y = get(x.init);
                    const caps = x.captures.map(get);
                    for (let i = 0; i < x.count; i++) {
                        tick();
                        y = invoke(x.fn, [i, y, ...caps]);
                    }
                }
                if (x.id !== undefined)
                    env.set(x.id, y);
            }
            tick();
            const t = b.term;
            if (t.op === 'ret')
                return t.args.length ? get(t.args[0]) : undefined;
            const e = t.op === 'jump' ? t.edge : get(t.cond) ? t.yes : t.no;
            passed = e.args.map(get);
            b = blocks.get(e.to);
        }
    }
    return { process(samples) { if (samples.length !== PROFILE.frames)
            throw Error('expected 128 frames'); input.set(samples); output.fill(0); fuel = v.work; invoke('process', []); return output.slice(); }, snapshot() { return new Uint8Array(buffer).slice(PROFILE.frames * 8, PROFILE.frames * 8 + v.stateBytes); } };
}
export function instantiate(verified, module) {
    const v = requireVerified(verified);
    requireCompiled(v, module);
    const instance = new WebAssembly.Instance(module, {}), { memory, process } = instance.exports;
    if (!(memory instanceof WebAssembly.Memory) || typeof process !== 'function' || memory.buffer.byteLength !== v.memoryBytes)
        throw Error('unexpected compiled module ABI');
    const input = new Float32Array(memory.buffer, 0, PROFILE.frames), output = new Float32Array(memory.buffer, PROFILE.frames * 4, PROFILE.frames);
    return { process(samples) { if (samples.length !== PROFILE.frames)
            throw Error('expected 128 frames'); input.set(samples); output.fill(0); process(); return output.slice(); }, snapshot() { return new Uint8Array(memory.buffer).slice(PROFILE.frames * 8, PROFILE.frames * 8 + v.stateBytes); } };
}
