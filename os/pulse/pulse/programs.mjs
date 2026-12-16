// Client-side source builder. This is NOT part of the trusted decoder.
export const p = (id, type) => ({ id, type });
export const c = (id, type, value) => ({ op: 'const', id, type, value });
export const op = (op, id, ...args) => ({ op, id, args });
export const read = (id, region, index) => ({ op: 'read', id, region, index });
export const write = (region, index, value) => ({ op: 'write', region, index, value });
export const repeat = (id, count, init, fn, ...captures) => ({ op: 'repeat', id, count, init, fn, captures });
export const ret = (...args) => ({ op: 'ret', args });
export const block = (name, params, ops, term) => ({ name, params, ops, term });
export const fn = (name, params, result, ...blocks) => ({ name, params, result, blocks });
export const state = (name, type, length = 1) => ({ name, type, length });
export const moduleOf = (state, ...functions) => ({ version: 'pulse/1', state, functions });
export const wire = x => JSON.stringify(x);
export function movingAverage(window = 256) {
    return moduleOf([state('history', 'f32', window), state('cursor', 'u32'), state('sum', 'f32')], fn('process', [], 'unit', block('entry', [], [
        c('zero', 'u32', 0), read('cursor0', 'cursor', 'zero'), read('sum0', 'sum', 'zero'),
        repeat('result', 128, 'sum0', 'step', 'cursor0'), c('n', 'u32', 128), c('mask', 'u32', window - 1),
        op('uadd', 'next', 'cursor0', 'n'), op('and', 'wrapped', 'next', 'mask'), write('cursor', 'zero', 'wrapped'), write('sum', 'zero', 'result')
    ], ret())), fn('step', [p('i', 'u32'), p('sum', 'f32'), p('cursor', 'u32')], 'f32', block('entry', [], [
        c('mask', 'u32', window - 1), op('uadd', 'offset', 'cursor', 'i'), op('and', 'k', 'offset', 'mask'),
        read('x', 'input', 'i'), read('old', 'history', 'k'), op('fsub', 'delta', 'x', 'old'), op('fadd', 'next', 'sum', 'delta'),
        write('history', 'k', 'x'), c('scale', 'f32', 1 / window), op('fmul', 'avg', 'next', 'scale'), write('output', 'i', 'avg')
    ], ret('next'))));
}
// An average over batches of 512 samples. Publishes the previous completed
// average as a held output signal, changing at the exact sample boundary.
export function batchAverage() {
    return moduleOf([state('sum', 'f32'), state('count', 'u32'), state('last', 'f32')], fn('process', [], 'unit', block('entry', [], [c('z', 'u32', 0), repeat('ignored', 128, 'z', 'step')], ret())), fn('step', [p('i', 'u32'), p('ignored', 'u32')], 'u32', block('entry', [], [c('z', 'u32', 0), c('one', 'u32', 1), c('mask', 'u32', 511), c('lastCount', 'u32', 511),
        read('count0', 'count', 'z'), op('and', 'count', 'count0', 'mask'), read('sum', 'sum', 'z'), read('x', 'input', 'i'), op('fadd', 'newSum', 'sum', 'x'),
        op('uadd', 'nextCount', 'count', 'one'), op('ueq', 'complete', 'count', 'lastCount')], { op: 'br', cond: 'complete', yes: { to: 'complete', args: ['newSum', 'z'] }, no: { to: 'continue', args: ['newSum', 'nextCount', 'z'] } }), block('complete', [p('total', 'f32'), p('zero', 'u32')], [c('scale', 'f32', 1 / 512), c('zf', 'f32', 0), op('fmul', 'mean', 'total', 'scale'), write('last', 'zero', 'mean'), write('sum', 'zero', 'zf'), write('count', 'zero', 'zero')], { op: 'jump', edge: { to: 'finish', args: ['zero'] } }), block('continue', [p('running', 'f32'), p('next', 'u32'), p('zero2', 'u32')], [write('sum', 'zero2', 'running'), write('count', 'zero2', 'next')], { op: 'jump', edge: { to: 'finish', args: ['zero2'] } }), block('finish', [p('zero3', 'u32')], [read('held', 'last', 'zero3'), write('output', 'i', 'held')], ret('zero3'))));
}
