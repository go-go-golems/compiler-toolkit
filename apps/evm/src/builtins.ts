// Strict Yul's Cancun dialect. A missing evaluator keeps an operation effectful
// even if its return value is dead (MLOAD, for example, can grow memory).
export type Builtin = {
  opcode: number;
  args: number;
  results: number;
  halt?: boolean;
  evaluate?: (...args: bigint[]) => bigint;
};

export const word = (x: bigint) => BigInt.asUintN(256, x);
const signed = (x: bigint) => BigInt.asIntN(256, x);

function pow(x: bigint, n: bigint) {
  let result = 1n;
  for (; n; n >>= 1n) {
    if (n & 1n) result = word(result * x);
    x = word(x * x);
  }
  return result;
}

const pure = <F extends (...args: bigint[]) => bigint>(opcode: number, evaluate: F) =>
  ({ opcode, args: evaluate.length as Parameters<F>['length'], results: 1, evaluate });
const read = <N extends number>(opcode: number, args: N) => ({ opcode, args, results: 1 });
const write = <N extends number>(opcode: number, args: N) => ({ opcode, args, results: 0 });
const halt = <N extends number>(opcode: number, args: N) => ({ opcode, args, results: 0, halt: true });

const entries = [
  ['stop', halt(0x00, 0)],
  ['add', pure(0x01, (x, y) => word(x + y))],
  ['mul', pure(0x02, (x, y) => word(x * y))],
  ['sub', pure(0x03, (x, y) => word(x - y))],
  ['div', pure(0x04, (x, y) => y ? x / y : 0n)],
  ['sdiv', pure(0x05, (x, y) => y ? word(signed(x) / signed(y)) : 0n)],
  ['mod', pure(0x06, (x, y) => y ? x % y : 0n)],
  ['smod', pure(0x07, (x, y) => y ? word(signed(x) % signed(y)) : 0n)],
  ['addmod', pure(0x08, (x, y, m) => m ? (x + y) % m : 0n)],
  ['mulmod', pure(0x09, (x, y, m) => m ? (x * y) % m : 0n)],
  ['exp', pure(0x0a, pow)],
  ['signextend', pure(0x0b, (i, x) => i >= 31n ? x : word(BigInt.asIntN(8 * (Number(i) + 1), x)))],
  ['lt', pure(0x10, (x, y) => BigInt(x < y))],
  ['gt', pure(0x11, (x, y) => BigInt(x > y))],
  ['slt', pure(0x12, (x, y) => BigInt(signed(x) < signed(y)))],
  ['sgt', pure(0x13, (x, y) => BigInt(signed(x) > signed(y)))],
  ['eq', pure(0x14, (x, y) => BigInt(x === y))],
  ['iszero', pure(0x15, x => BigInt(!x))],
  ['and', pure(0x16, (x, y) => x & y)],
  ['or', pure(0x17, (x, y) => x | y)],
  ['xor', pure(0x18, (x, y) => x ^ y)],
  ['not', pure(0x19, x => word(~x))],
  ['byte', pure(0x1a, (i, x) => i >= 32n ? 0n : (x >> (8n * (31n - i))) & 255n)],
  ['shl', pure(0x1b, (n, x) => n >= 256n ? 0n : word(x << n))],
  ['shr', pure(0x1c, (n, x) => n >= 256n ? 0n : x >> n)],
  ['sar', pure(0x1d, (n, x) => word(signed(x) >> (n >= 256n ? 255n : n)))],
  ['keccak256', read(0x20, 2)],
  ['address', read(0x30, 0)], ['balance', read(0x31, 1)], ['origin', read(0x32, 0)],
  ['caller', read(0x33, 0)], ['callvalue', read(0x34, 0)], ['calldataload', read(0x35, 1)],
  ['calldatasize', read(0x36, 0)], ['calldatacopy', write(0x37, 3)], ['codesize', read(0x38, 0)],
  ['codecopy', write(0x39, 3)], ['datacopy', write(0x39, 3)], ['gasprice', read(0x3a, 0)],
  ['extcodesize', read(0x3b, 1)], ['extcodecopy', write(0x3c, 4)], ['returndatasize', read(0x3d, 0)],
  ['returndatacopy', write(0x3e, 3)], ['extcodehash', read(0x3f, 1)],
  ['blockhash', read(0x40, 1)], ['coinbase', read(0x41, 0)], ['timestamp', read(0x42, 0)],
  ['number', read(0x43, 0)], ['prevrandao', read(0x44, 0)], ['gaslimit', read(0x45, 0)],
  ['chainid', read(0x46, 0)], ['selfbalance', read(0x47, 0)], ['basefee', read(0x48, 0)],
  ['blobhash', read(0x49, 1)], ['blobbasefee', read(0x4a, 0)],
  ['pop', write(0x50, 1)], ['mload', read(0x51, 1)], ['mstore', write(0x52, 2)],
  ['mstore8', write(0x53, 2)], ['sload', read(0x54, 1)], ['sstore', write(0x55, 2)],
  ['msize', read(0x59, 0)], ['gas', read(0x5a, 0)], ['tload', read(0x5c, 1)],
  ['tstore', write(0x5d, 2)], ['mcopy', write(0x5e, 3)],
  ['log0', write(0xa0, 2)], ['log1', write(0xa1, 3)], ['log2', write(0xa2, 4)],
  ['log3', write(0xa3, 5)], ['log4', write(0xa4, 6)],
  ['create', read(0xf0, 3)], ['call', read(0xf1, 7)], ['callcode', read(0xf2, 7)],
  ['return', halt(0xf3, 2)], ['delegatecall', read(0xf4, 6)], ['create2', read(0xf5, 4)],
  ['staticcall', read(0xfa, 6)], ['revert', halt(0xfd, 2)], ['invalid', halt(0xfe, 0)],
  ['selfdestruct', halt(0xff, 1)],
] as const;

export const builtins: ReadonlyMap<string, Builtin> = new Map<string, Builtin>(entries);
export type OpcodeDefs = {
  [E in typeof entries[number] as `evm.${E[0]}`]: { args: E[1]['args']; attrs: {} };
};
