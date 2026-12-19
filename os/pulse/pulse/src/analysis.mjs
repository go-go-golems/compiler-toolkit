// Reusable acyclic graph and range machinery, independent of audio and mid.
import { UMAX, U32_EVAL } from './u32.mjs';
const defaultError = msg => { throw Error(msg); };
export function unique(items, key, where, error = defaultError) { const m = new Map(); for (const x of items) {
    const k = key(x);
    if (m.has(k))
        error(`${where}: duplicate ${k}`);
    m.set(k, x);
} return m; }
export function dag(nodes, roots, successors, where, error = defaultError) {
    const marks = new Map(), order = [];
    function visit(id) { if (!nodes.has(id))
        error(`${where}: unknown target ${id}`); if (marks.get(id) === 1)
        error(`${where}: cycle at ${id}`); if (marks.get(id) === 2)
        return; marks.set(id, 1); for (const s of successors(nodes.get(id)))
        visit(s); marks.set(id, 2); order.push(id); }
    for (const r of roots)
        visit(r);
    if (order.length !== nodes.size)
        error(`${where}: unreachable node`);
    return order.reverse();
}
export const u = (lo = 0, hi = UMAX) => ({ type: 'u32', lo, hi });
export const full = t => t === 'u32' ? u() : t === 'bool' ? { type: 'bool', lo: 0, hi: 1 } : { type: t };
export const literal = (t, v) => t === 'f32' ? full(t) : { type: t, lo: v, hi: v };
export function join(a, b) { if (!a)
    return b; if (!b)
    return a; if (a.type !== b.type)
    throw Error('internal type mismatch'); return a.lo === undefined ? full(a.type) : { type: a.type, lo: Math.min(a.lo, b.lo), hi: Math.max(a.hi, b.hi) }; }
export function transfer(op, a, b, result) {
    if (result === 'f32')
        return full(result);
    if (a.lo === undefined || b.lo === undefined)
        return full(result);
    if (a.lo === a.hi && b.lo === b.hi)
        return literal(result, U32_EVAL[op](a.lo, b.lo));
    if (op === 'ult') {
        if (a.hi < b.lo)
            return literal('bool', 1);
        if (a.lo >= b.hi)
            return literal('bool', 0);
        return full('bool');
    }
    if (op === 'ueq') {
        if (a.hi < b.lo || b.hi < a.lo)
            return literal('bool', 0);
        return full('bool');
    }
    switch (op) {
        case 'uadd': return a.hi + b.hi <= UMAX ? u(a.lo + b.lo, a.hi + b.hi) : u();
        case 'usub': return a.lo >= b.hi ? u(a.lo - b.hi, a.hi - b.lo) : u();
        // Products <= UMAX are exactly representable as JS numbers.
        case 'umul': return a.hi * b.hi <= UMAX ? u(a.lo * b.lo, a.hi * b.hi) : u();
        case 'and': return u(0, Math.min(a.hi, b.hi));
        case 'ushr':
            if (b.lo === b.hi) {
                const n = b.lo & 31;
                return u(a.lo >>> n, a.hi >>> n);
            }
            return u();
        case 'shl':
            if (b.lo === b.hi) {
                const m = 2 ** (b.lo & 31);
                if (a.hi * m <= UMAX)
                    return u(a.lo * m, a.hi * m);
            }
            return u();
        default: return full(result);
    }
}
// Bounded saturating arithmetic for analysis, so cost multiplication cannot overflow.
export const plus = (a, b, cap) => Math.min(cap, a + b);
export const times = (a, b, cap) => a === 0 || b === 0 ? 0 : a > cap / b ? cap : a * b;
