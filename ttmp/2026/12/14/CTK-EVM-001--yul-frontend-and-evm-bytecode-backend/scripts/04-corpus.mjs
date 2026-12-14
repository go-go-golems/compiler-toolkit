import { word, solcInput } from './02-reference.mjs';
import { readFileSync } from 'node:fs';

const max = (1n << 256n) - 1n;
const sign = 1n << 255n;
const ok = (data = '', storage = {}) => ({ data, storage, outcome: 'return' });
const revert = (data = '') => ({ data, storage: {}, outcome: 'revert' });
const result = (...xs) => ok(xs.map(word).join(''));
const store = (value, data = word(value)) => ok(data, { [word(0)]: word(value) });
const object = code => `object "Fixture" { code { ${code} } }`;
const cases = (...answers) => answers.map(([x, answer]) => [word(x), answer]);

// Enumerate every pair. For the three-argument operations z=(i+j) mod N
// covers every (x,z) and every (y,z) pair as well. Constants exercise folding,
// calldata exercises the same instruction with operands unknown at compile time.
export const boundary = [0n, 1n, 2n, 7n, 31n, 32n, 127n, 128n, 255n, 256n, 257n, sign - 1n, sign, max - 1n, max];
export const ops = [
  ['iszero', 'not'],
  'add mul sub div sdiv mod smod exp signextend lt gt slt sgt eq and or xor byte shl shr sar'.split(' '),
  ['addmod', 'mulmod']
];
function* arithmetic() {
  const n = boundary.length;
  for (const [i, x] of boundary.entries()) for (const [j, y] of boundary.entries()) {
    const args = [x, y, boundary[(i + j) % n]];
    const lines = [];
    for (const forms of [args.map(String), ['calldataload(0)', 'calldataload(32)', 'calldataload(64)']]) {
      for (const [index, names] of ops.entries()) for (const name of names) {
        lines.push(`mstore(${lines.length * 32}, ${name}(${forms.slice(0, index + 1).join(',')}))`);
      }
    }
    lines.push(`return(0, ${lines.length * 32})`);
    yield { name: `words/${i}/${j}`, source: object(lines.join('\n')), calls: [[args.map(word).join('')]] };
  }
}

export function* fixtures(solc) {
  const basic = (name, code, answer) => ({ name, source: object(code), calls: [['', answer]] });
  yield basic('wide', `mstore(0, addmod(${max},1,3)) mstore(32,mulmod(${max},2,7))
    mstore(64, sdiv(${sign}, ${max})) mstore(96, sar(256, ${sign}))
    mstore(128, div(42,0)) mstore(160, signextend(0,128)) return(0,192)`,
    result(1, 2, sign, max, 0, -128));
  yield basic('order', `function mark(a) -> r { sstore(0,add(mul(sload(0),10),a)) r := a }
    mstore(0,sub(mark(3),mark(1))) return(0,32)`, store(13, word(2)));
  yield basic('tuples', `let x, y := split(17) x,y := swap(x,y)
    mstore(0,x) mstore(32,y) return(0,64)
    function split(n) -> q,r { q := div(n,5) r := mod(n,5) }
    function swap(a,b) -> i,j { i := b j := a }`, result(2, 3));
  yield basic('literal', `mstore(0,"ABC") mstore(32, hex"00abaa") mstore(64,true)
    let z mstore(96,z) return(0,128)`, ok('414243'.padEnd(64,'0') + '00abaa'.padEnd(64,'0') + word(1) + word(0)));
  yield basic('dead-load', 'pop(mload(64)) mstore(0,msize()) return(0,32)', result(96));
  yield basic('hash', 'mstore(0,keccak256(0,0)) return(0,32)',
    ok('c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470'));
  yield basic('transient', 'tstore(7,42) mstore(0,tload(7)) return(0,32)', result(42));
  yield basic('overlap', 'mstore(0,"abcd") mcopy(1,0,4) return(0,5)', ok('6161626364'));
  yield basic('rollback', 'sstore(0,99) mstore(0,123) revert(0,32)', revert(word(123)));
  yield basic('precompile', `mstore(0,42) let success := staticcall(gas(),4,0,32,64,32)
    mstore(0,success) mstore(32,returndatasize()) return(0,96)`, result(1,32,42));
  yield basic('stop', 'sstore(0,11) stop() sstore(0,22)', store(11, ''));
  yield basic('invalid', 'invalid()', { data:'', storage:{}, outcome:'invalid' });
  yield { name:'flow', source:object(`function f(n) -> r {
    if iszero(n) { r := 42 leave }
    for { let i := 0 } lt(i,n) { i := add(i,1) } {
      switch i case 1 { continue } case 5 { break } default { r := add(mul(r,10),i) }
    }
  } mstore(0,f(calldataload(0))) return(0,32)`),
    calls:cases([0,result(42)],[1,result(0)],[2,result(0)],[4,result(23)],[5,result(234)],[6,result(234)],[max,result(234)]) };
  yield { name:'nested-loops', source:object(`let n := calldataload(0) let sum
    for { let i := 0 } lt(i,n) { i := add(i,1) } {
      for { let j := 0 } lt(j,i) { j := add(j,1) } {
        if eq(j,1) { continue } if eq(j,4) { break } sum := add(sum, add(i,j))
      }
    } mstore(0,sum) return(0,32)`), calls:cases(...[0,1,2,3,4,5,6,7].map(n => {
      let sum = 0;
      for (let i=0;i<n;++i) for (let j=0;j<Math.min(4,i);++j) if (j!==1) sum+=i+j;
      return [n,result(sum)];
    })) };
  yield { name:'data', source: `object "Deploy" {
    code { datacopy(0,dataoffset("Run"),datasize("Run")) return(0,datasize("Run")) }
    object "Run" { code { datacopy(0,dataoffset("blob"),datasize("blob")) return(0,datasize("blob")) }
      data "blob" hex"00aabbcc00" }
  }`, create:true, calls:[['',ok('00aabbcc00')]] };
  yield { name:'relocation', source: `object "Run" {
    code { datacopy(0,dataoffset("payload"),datasize("payload")) return(0,datasize("payload")) }
    data "pad" hex"${'aa'.repeat(256)}" data "payload" hex"f0cafe"
  }`, calls:[['',ok('f0cafe')]] };
  const counter = readFileSync(new URL('./Counter.sol', import.meta.url), 'utf8');
  const artifact = solcInput(solc, counter, 'Solidity', true);
  const selector = artifact.evm.methodIdentifiers['bump(uint256)'];
  for (const kind of ['ir', 'irOptimized']) {
    yield { name:'counter/' + kind, source:artifact[kind], create:true, direct:artifact.evm.bytecode.object,
      calls:[['',revert()],['ffffffff'+word(1),revert()],[selector,revert()],[selector+word(0),revert()],
        ...[1n,42n,sign,max].map(x=>[selector+word(x),store(x)])] };
  }
  const sum = solcInput(solc,readFileSync(new URL('./Sum.sol',import.meta.url),'utf8'),'Solidity',true);
  const method = sum.evm.methodIdentifiers['sum(uint256[])'];
  const pack = (...xs) => method + word(32) + word(xs.length) + xs.map(word).join('');
  for (const kind of ['ir','irOptimized']) {
    yield { name:'sum/' + kind, source:sum[kind], create:true, direct:sum.evm.bytecode.object,
      calls:[[pack(), result(0)], [pack(0,0,0),result(0)], [pack(40,0,2),result(42)],
        [pack(max),result(max)],[pack(max,1),revert('4e487b71' + word(17))],
        [pack(1,2).slice(0,-2),revert()], [method+word(max)+word(0),revert()],
        [method+word(32)+word(max),revert()]] };
  }
  yield basic('recursive', `function product(n) -> r {
    if iszero(n) { r := 1 leave } r := mul(n,product(sub(n,1)))
  } mstore(0,product(6)) return(0,32)`, result(720));
  yield basic('calldata-copy', `calldatacopy(32,0,32) mstore8(63,42)
      mstore(0,calldatasize()) return(0,64)`, result(0,42));
  yield basic('calls', `mstore(0,42)
    mstore(32,call(gas(),4,0,0,32,64,32))
    mstore(96,callcode(gas(),4,0,0,32,128,32))
    mstore(160,delegatecall(gas(),4,0,32,192,32))
    returndatacopy(224,0,32) return(32,224)`, result(1,42,1,42,1,42,42));
  yield basic('create', `mstore(0,iszero(create(0,0,1)))
    mstore(32,iszero(create2(0,0,1,42))) return(0,64)`, result(0,0));
  yield basic('destruct', 'selfdestruct(caller())', ok());
  yield basic('self', `mstore(0,eq(codesize(),extcodesize(address())))
    mstore(32,gt(extcodehash(address()),0))
    extcodecopy(address(),64,0,32) codecopy(96,0,32)
    mstore(64,eq(mload(64),mload(96))) return(0,96)`,result(1,1,1));
  const env = 'address() balance(address()) origin() caller() callvalue() gasprice() blockhash(0) coinbase() timestamp() number() prevrandao() gaslimit() chainid() selfbalance() basefee() blobhash(0) blobbasefee()'.split(' ');
  yield { ...basic('context', env.map((e,i)=>'mstore('+32*i+','+e+')').join(' ') + ' log0(0,'+32*env.length+')',ok()),
    // Match opcodes. Geth prints the historical DIFFICULTY mnemonic for PREVRANDAO (0x44).
    trace:[0x30,0x31,0x32,0x33,0x34,0x3a,0x40,0x41,0x42,0x43,0x44,0x45,0x46,0x47,0x48,0x49,0x4a] };
  const topics = [[],[1],[1,2],[1,2,3],[1,2,3,4]];
  yield { ...basic('logs', 'mstore(0,42) ' + topics.map(t=>'log'+t.length+'('+[0,32,...t].join(',')+')').join(' '),ok()),
    logs:topics.map(t=>({topics:t.map(word),data:word(42)})) };
  yield* arithmetic();
}
