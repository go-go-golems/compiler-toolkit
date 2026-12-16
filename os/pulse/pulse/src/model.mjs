// Pulse/1 wire language. No host pointers, client facts, or raw mid operations.
export const TYPES = Object.freeze(['u32', 'f32', 'bool']);
import { UMAX, U32_EVAL } from './u32.mjs';
export { UMAX };
export const PROFILE = Object.freeze({ frames: 128, maxStateBytes: 4096, maxWork: 20000,
    maxWireBytes: 131072, maxFunctions: 24, maxBlocks: 96, maxOps: 2048,
    maxParams: 12, maxRepeat: 1024, maxAnalysisSteps: 100000 });
export const OPS = Object.freeze({
    uadd: ['u32', 'u32', 'u32'], usub: ['u32', 'u32', 'u32'], umul: ['u32', 'u32', 'u32'],
    and: ['u32', 'u32', 'u32'], or: ['u32', 'u32', 'u32'], xor: ['u32', 'u32', 'u32'],
    shl: ['u32', 'u32', 'u32'], ushr: ['u32', 'u32', 'u32'],
    ult: ['u32', 'u32', 'bool'], ueq: ['u32', 'u32', 'bool'],
    fadd: ['f32', 'f32', 'f32'], fsub: ['f32', 'f32', 'f32'], fmul: ['f32', 'f32', 'f32'],
    fdiv: ['f32', 'f32', 'f32'], flt: ['f32', 'f32', 'bool'], feq: ['f32', 'f32', 'bool'],
});
for (const a of Object.values(OPS))
    Object.freeze(a);
export const MID_OP = Object.freeze({ uadd: 'i32.add', usub: 'i32.sub', umul: 'i32.mul', and: 'i32.and', or: 'i32.or', xor: 'i32.xor', shl: 'i32.shl', ushr: 'i32.shr_u', ult: 'i32.lt_u', ueq: 'i32.eq', fadd: 'f32.add', fsub: 'f32.sub', fmul: 'f32.mul', fdiv: 'f32.div', flt: 'f32.lt', feq: 'f32.eq' });
export class PulseError extends Error {
    constructor(stage, message) { super(`${stage}: ${message}`); this.name = 'PulseError'; this.stage = stage; }
}
export const fail = (stage, msg) => { throw new PulseError(stage, msg); };
export function evalOp(op, a, b) {
    if (Object.hasOwn(U32_EVAL, op))
        return U32_EVAL[op](a, b);
    switch (op) {
        case 'flt': return +(a < b);
        case 'feq': return +(a === b);
        case 'fadd': return Math.fround(a + b);
        case 'fsub': return Math.fround(a - b);
        case 'fmul': return Math.fround(a * b);
        case 'fdiv': return Math.fround(a / b);
        default: throw Error(`internal: ${op}`);
    }
}
const own = (o, k) => Object.hasOwn(o, k);
function obj(v, keys, where) { if (!v || typeof v !== 'object' || Array.isArray(v))
    fail('decode', `${where}: object expected`); const actual = Object.keys(v); if (actual.length !== keys.length || !keys.every(k => own(v, k)))
    fail('decode', `${where}: expected exactly ${keys.join(', ')}`); return v; }
function arr(v, max, where) { if (!Array.isArray(v) || v.length > max)
    fail('decode', `${where}: invalid array (max ${max})`); return v; }
function name(v, where) { if (typeof v !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(v))
    fail('decode', `${where}: bad identifier`); return v; }
function integer(v, lo, hi, where) { if (!Number.isInteger(v) || v < lo || v > hi)
    fail('decode', `${where}: expected integer ${lo}..${hi}`); return v; }
function type(v, where, unit = false) { if (!TYPES.includes(v) && !(unit && v === 'unit'))
    fail('decode', `${where}: invalid type`); return v; }
function params(v, where) { return arr(v, PROFILE.maxParams, where).map((p, i) => { obj(p, ['id', 'type'], where); return { id: name(p.id, where), type: type(p.type, where) }; }); }
function refList(v, where) { return arr(v, PROFILE.maxParams, where).map(x => name(x, where)); }
function edge(e, w) { obj(e, ['to', 'args'], w); return { to: name(e.to, w), args: refList(e.args, w) }; }
function term(t, w) {
    if (!t || typeof t !== 'object')
        fail('decode', `${w}: invalid terminator`);
    switch (t.op) {
        case 'ret':
            obj(t, ['op', 'args'], w);
            return { op: 'ret', args: refList(t.args, w) };
        case 'jump':
            obj(t, ['op', 'edge'], w);
            return { op: 'jump', edge: edge(t.edge, w) };
        case 'br':
            obj(t, ['op', 'cond', 'yes', 'no'], w);
            return { op: 'br', cond: name(t.cond, w), yes: edge(t.yes, w), no: edge(t.no, w) };
        default: fail('decode', `${w}: unknown terminator`);
    }
}
function instr(x, w) {
    if (!x || typeof x !== 'object')
        fail('decode', `${w}: invalid operation`);
    const op = x.op;
    if (typeof op !== 'string')
        fail('decode', `${w}: invalid op`);
    if (own(OPS, op)) {
        obj(x, ['op', 'id', 'args'], w);
        const args = refList(x.args, w);
        if (args.length !== 2)
            fail('decode', `${w}: binary operation arity`);
        return { op, id: name(x.id, w), args };
    }
    switch (op) {
        case 'const': {
            obj(x, ['op', 'id', 'type', 'value'], w);
            const t = type(x.type, w);
            let v = x.value;
            if (t === 'f32') {
                if (typeof v !== 'number' || !Number.isFinite(Math.fround(v)))
                    fail('decode', `${w}: expected finite f32 literal`);
                v = Math.fround(v);
            }
            else
                v = integer(v, 0, t === 'bool' ? 1 : UMAX, w);
            return { op, id: name(x.id, w), type: t, value: v };
        }
        case 'read':
            obj(x, ['op', 'id', 'region', 'index'], w);
            return { op, id: name(x.id, w), region: name(x.region, w), index: name(x.index, w) };
        case 'write':
            obj(x, ['op', 'region', 'index', 'value'], w);
            return { op, region: name(x.region, w), index: name(x.index, w), value: name(x.value, w) };
        case 'call':
            obj(x, ['op', 'id', 'fn', 'args'], w);
            return { op, id: name(x.id, w), fn: name(x.fn, w), args: refList(x.args, w) };
        case 'repeat':
            obj(x, ['op', 'id', 'count', 'init', 'fn', 'captures'], w);
            return { op, id: name(x.id, w), count: integer(x.count, 1, PROFILE.maxRepeat, w), init: name(x.init, w), fn: name(x.fn, w), captures: refList(x.captures, w) };
        default: fail('decode', `${w}: forbidden operation ${op}`);
    }
}
export function deepFreeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    for (const v of Object.values(o))
        deepFreeze(v);
    Object.freeze(o);
} return o; }
export function decode(text) {
    if (typeof text !== 'string' || text.length > PROFILE.maxWireBytes || new TextEncoder().encode(text).length > PROFILE.maxWireBytes)
        fail('decode', 'wire size limit');
    let p;
    try {
        p = JSON.parse(text);
    }
    catch {
        fail('decode', 'invalid JSON');
    }
    obj(p, ['version', 'state', 'functions'], 'module');
    if (p.version !== 'pulse/1')
        fail('decode', 'unsupported version');
    const state = arr(p.state, 32, 'state').map(s => { obj(s, ['name', 'type', 'length'], 'state'); const t = type(s.type, 'state'); if (t === 'bool')
        fail('decode', 'bool memory unsupported'); return { name: name(s.name, 'state'), type: t, length: integer(s.length, 1, PROFILE.maxStateBytes / 4, 'state') }; });
    let nb = 0, no = 0;
    const functions = arr(p.functions, PROFILE.maxFunctions, 'functions').map(f => { obj(f, ['name', 'params', 'result', 'blocks'], 'function'); const n = name(f.name, 'function'); const blocks = arr(f.blocks, PROFILE.maxBlocks, n).map(b => { obj(b, ['name', 'params', 'ops', 'term'], n); nb++; const ops = arr(b.ops, PROFILE.maxOps, n).map((x, i) => { no++; return instr(x, `${n}/${b.name}/${i}`); }); return { name: name(b.name, n), params: params(b.params, n), ops, term: term(b.term, n) }; }); return { name: n, params: params(f.params, n), result: type(f.result, n, true), blocks }; });
    if (nb > PROFILE.maxBlocks || no > PROFILE.maxOps)
        fail('decode', 'total IR size limit');
    return deepFreeze({ version: p.version, state, functions });
}
export function operands(x) { switch (x.op) {
    case 'const': return [];
    case 'read': return [x.index];
    case 'write': return [x.index, x.value];
    case 'repeat': return [x.init, ...x.captures];
    default: return x.args;
} }
export function edges(t) { return t.op === 'jump' ? [t.edge] : t.op === 'br' ? [t.yes, t.no] : []; }
