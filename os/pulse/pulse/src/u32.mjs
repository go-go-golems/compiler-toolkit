// Shared bit-vector semantics. No Pulse or mid dependency.
export const UMAX = 0xffffffff;
export const U32_EVAL = Object.freeze({
    uadd: (a, b) => (a + b) >>> 0, usub: (a, b) => (a - b) >>> 0, umul: (a, b) => Math.imul(a, b) >>> 0,
    and: (a, b) => (a & b) >>> 0, or: (a, b) => (a | b) >>> 0, xor: (a, b) => (a ^ b) >>> 0,
    shl: (a, b) => (a << b) >>> 0, ushr: (a, b) => a >>> b, ult: (a, b) => +(a < b), ueq: (a, b) => +(a === b),
});
