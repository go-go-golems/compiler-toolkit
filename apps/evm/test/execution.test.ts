import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { evm } from '../src/index.ts';

// Independent stack and branch checks for the small programs below. Only
// model instructions they use. The differential suite runs full cases in Geth.
function run(code: Uint8Array, input = 0n) {
  const stack: bigint[] = [], storage = new Map<bigint, bigint>();
  const memory = new Uint8Array(code.length + 3 * 32); // whole runtime image plus three scratch words
  const pop = () => stack.pop() ?? assert.fail('stack underflow');
  const push = (x: bigint) => stack.push(BigInt.asUintN(256, x));
  const index = (depth: number) => {
    assert.ok(depth <= stack.length, 'stack access out of range');
    return stack.length - depth;
  };
  // The only backwards edges in these fixtures are the nested loops (at
  // most 8 x 8 iterations) and six recursive calls. Bound faulty jumps too.
  let budget = code.length * (8 + 1) ** 2, pc = 0;
  while (budget-- > 0) {
    assert.ok(stack.length <= 1024);
    const op = code[pc++];
    if (op >= 0x5f && op <= 0x7f) {
      let n = 0n;
      for (let i = 0; i < op - 0x5f; i++) n = n * 256n + BigInt(code[pc++]);
      push(n);
    } else if (op >= 0x80 && op <= 0x8f) push(stack[index(op - 0x7f)]);
    else if (op >= 0x90 && op <= 0x9f) {
      const i = index(op - 0x8e), top = index(1);
      [stack[i], stack[top]] = [stack[top], stack[i]];
    } else switch (op) {
      case 0x00: return { storage, data: new Uint8Array(), reverted: false };
      case 0x01: push(pop() + pop()); break;
      case 0x02: push(pop() * pop()); break;
      case 0x03: push(pop() - pop()); break;
      case 0x10: push(BigInt(pop() < pop())); break;
      case 0x14: push(BigInt(pop() === pop())); break;
      case 0x15: push(BigInt(!pop())); break;
      case 0x35: assert.equal(pop(), 0n); push(input); break;
      case 0x38: push(BigInt(code.length)); break;
      case 0x39: {
        const to = Number(pop()), from = Number(pop()), size = Number(pop());
        memory.set(code.slice(from, from + size), to);
        break;
      }
      case 0x50: pop(); break;
      case 0x52: {
        const to = Number(pop());
        let x = pop();
        for (let i = 31; i >= 0; i--, x >>= 8n) memory[to + i] = Number(x & 255n);
        break;
      }
      case 0x54: push(storage.get(pop()) ?? 0n); break;
      case 0x55: storage.set(pop(), pop()); break;
      case 0x56:
      case 0x57: {
        const dst = Number(pop());
        if (op === 0x56 || pop()) {
          assert.equal(code[dst], 0x5b, 'jump target must be JUMPDEST');
          pc = dst;
        }
        break;
      }
      case 0x5b: break;
      case 0xf3:
      case 0xfd: {
        const start = Number(pop());
        if (op === 0xfd) storage.clear();
        return { storage, data: memory.slice(start, start + Number(pop())), reverted: op === 0xfd };
      }
      default: assert.fail('unexpected instruction at ' + (pc - 1) + ', opcode ' + op);
    }
  }
  assert.fail('exceeded fixture instruction budget');
}

function* variants(source: string) {
  const g = evm.compiler(source);
  for (const p of [evm.baseline, evm.standard]) yield g.set('plan', p).get('bytecode');
}
const read = (bytes: Uint8Array) => bytes.reduce((x, b) => x * 256n + BigInt(b), 0n);

test('observable arguments run right to left while subtraction uses logical order', () => {
  for (const code of variants(`{
    function digit(x) -> r { sstore(0, add(mul(sload(0), 10), x)) r := x }
    mstore(0, sub(digit(7), digit(2))) return(0, 32)
  }`)) {
    const { storage, data } = run(code);
    assert.equal(storage.get(0n), 27n);
    assert.equal(read(data), 5n);
  }
});

test('multiple results, lexical functions, simultaneous assignment and dead projections', () => {
  for (const code of variants(`{
    let a, b, c := choose(9, 5)
    a, b := swap(a, b)
    mstore(0, add(mul(a, 10), b))
    mstore(32, outer(13))
    return(0, 64)
    function choose(x, y) -> i, j, unused { i := x j := y unused := 11 }
    function swap(x, y) -> i, j { i := y j := x }
    function outer(x) -> out {
      out := twice(x)
      function twice(y) -> r { if y { r := add(y, y) leave } r := 42 }
    }
  }`)) {
    const { data } = run(code);
    assert.equal(read(data.slice(0, 32)), 59n);
    assert.equal(read(data.slice(32)), 26n);
  }
});

test('branch joins distinguish operand positions, aliasing and full-width keys', () => {
  for (const code of variants(`{
    let a := 3 let b := 7 let c := 1
    switch calldataload(0)
    case 0 { a := b b := c }
    case 1 { c := b b := a }
    case 0x8000000000000000000000000000000000000000000000000000000000000000 { a := c b := c }
    default {}
    mstore(0, add(add(mul(100, a), mul(10, b)), c)) return(0, 32)
  }`)) {
    for (const [n, expected] of [[0n, 711n], [1n, 337n], [1n << 255n, 111n], [42n, 371n]])
      assert.equal(read(run(code, n).data), expected);
  }
});

test('nested loops carry values across break, continue, fallthrough and early return', () => {
  for (const code of variants(`{
    mstore(0, pairs(calldataload(0))) return(0, 32)
    function pairs(n) -> total {
      if iszero(n) { total := 100 leave }
      for { let i } lt(i, n) { i := add(i, 1) } {
        for { let j } lt(j, i) { j := add(j, 1) } {
          switch j case 1 { continue } case 4 { break }
          total := add(total, add(i, j))
        }
      }
    }
  }`)) {
    for (let n = 0; n <= 8; n++) {
      let result = n ? 0 : 100;
      for (let i = 0; i < n; i++) for (let j = 0; j < i && j < 4; j++) if (j !== 1) result += i + j;
      assert.equal(read(run(code, BigInt(n)).data), BigInt(result));
    }
  }
});

test('recursive calls retain caller words and return to their own continuation', () => {
  for (const code of variants(`{
    function fact(n) -> r {
      if iszero(n) { r := 1 leave }
      r := mul(n, fact(sub(n, 1)))
    }
    mstore(0, fact(6)) return(0, 32)
  }`)) assert.equal(read(run(code).data), 720n);
});

test('revert and stop terminate the invocation, including inside a function', () => {
  for (const code of variants(`{
    function abort() { mstore(0, 17) revert(0, 32) }
    sstore(0, 42)
    if calldataload(0) { abort() }
    stop()
    sstore(0, 1)
  }`)) {
    assert.equal(run(code).storage.get(0n), 42n);
    const result = run(code, 1n);
    assert.equal(result.reverted, true);
    assert.equal(read(result.data), 17n);
  }
});

test('child object addresses restart at zero and cross a one-byte relocation boundary', () => {
  const source = `object "Deploy" {
    code {
      datacopy(0, dataoffset("Runtime"), datasize("Runtime"))
      return(0, datasize("Runtime"))
    }
    object "Runtime" {
      code {
        datacopy(0, dataoffset("blob"), datasize("blob"))
        return(0, datasize("blob"))
      }
      data ".metadata" hex"ee"
      data "pad" hex"${'af'.repeat(256)}"
      data "blob" hex"cafef00d"
    }
  }`;
  for (const code of variants(source)) {
    const runtime = run(code).data;
    assert.equal(runtime[runtime.length - 1], 0xee);
    assert.equal(read(run(runtime).data), 0xcafef00dn);
  }
});

test('qualified and self-relative data symbols resolve against the complete object', () => {
  const source = `object "Root" {
    code {
      mstore(0, eq(datasize("Root"), codesize()))
      mstore(32, dataoffset("Root"))
      datacopy(64, dataoffset("Child.Leaf.data"), datasize("Child.Leaf.data"))
      return(0, 66)
    }
    object "Child" { code {} object "Leaf" { code {} data "data" "xy" } }
  }`;
  for (const code of variants(source)) {
    const { data } = run(code);
    assert.equal(read(data.slice(0, 32)), 1n);
    assert.equal(read(data.slice(32, 64)), 0n);
    assert.equal(read(data.slice(64)), 0x7879n);
  }
});

test('CLI accepts Yul on stdin and reports syntax errors at source positions', () => {
  const cli = (input: string, ...args: string[]) => spawnSync(process.execPath,
    ['--conditions=ctk-source', 'src/cli.ts', ...args, '-'], { input, encoding: 'utf8' });
  const src = '{ mstore(0, add(40, 2)) return(0, 32) }';
  const hex = cli(src);
  assert.equal(hex.status, 0, hex.stderr);
  assert.equal(read(run(Buffer.from(hex.stdout.trim(), 'hex')).data), 42n);
  assert.match(cli(src, '--listing', '--baseline').stdout, /ADD/);
  assert.match(cli('{\n foo() }').stderr, /2:2.*foo/);
});

test('hex, escaped and quoted names address identical data', () => {
  const src = String.raw`object "Root" {
    code {
      datacopy(0, dataoffset(hex"4142"), datasize("\x41B"))
      datacopy(1, dataoffset("\u0041B"), datasize("AB"))
      return(0, 2)
    }
    data "AB" hex"7e"
  }`;
  for (const code of variants(src)) assert.equal(read(run(code).data), 0x7e7en);
});
