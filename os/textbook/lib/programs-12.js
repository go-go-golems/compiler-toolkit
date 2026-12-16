// lib/programs-12.js — Chapter 12's extensions for OS-6 Sieve, in WAT. Each exports run(len) → i32, where len is the
// payload length (0…112); the message's view is at address 0 (header 0…15, payload from 16), the scratch area at
// 1024…1535. Helpers: sieve.map_get, sieve.map_add, sieve.emit (lib/os6.js).
const P = {};
const HEAD = (imports = ['map_add']) => imports.map((h) => ({
  map_add: '  (import "sieve" "map_add" (func $map_add (param i32 i32)))',
  map_get: '  (import "sieve" "map_get" (func $map_get (param i32) (result i32)))',
  emit: '  (import "sieve" "emit" (func $emit (param i32 i32)))',
}[h])).join('\n');

// count: one counter per sender, the low four bits of `from`.
P.count = `(module
${HEAD()}
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32)
    i32.const 0
    i32.load
    i32.const 15
    i32.and
    i32.const 1
    call $map_add
    i32.const 1))`;

// sum: add up the payload's bytes in map[0]. A loop bounded by len.
P.sum = `(module
${HEAD()}
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32) (local $i i32) (local $s i32)
    block $done
      loop $next
        local.get $i
        local.get $len
        i32.ge_u
        br_if $done
        local.get $s
        local.get $i
        i32.load8_u offset=16
        i32.add
        local.set $s
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $next
      end
    end
    i32.const 0
    local.get $s
    call $map_add
    i32.const 1))`;

// word: payload byte 0 is an offset; if a 4-byte word at that offset fits in the payload, accept the message when
// the word is not zero. Safe, but the check is on off + 4, not on off: Sieve without links rejects it.
P.word = `(module
${HEAD([])}
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32) (local $off i32)
    i32.const 16
    i32.load8_u
    local.set $off
    local.get $off
    i32.const 4
    i32.add
    i32.const 112
    i32.le_u
    if (result i32)
      local.get $off
      i32.load offset=16
      i32.const 0
      i32.ne
    else
      i32.const 0
    end))`;

// wrap: the same idea with the check written off <= len − 4. When len < 4 the subtraction wraps around to a huge
// number, the check passes for every offset, and the load reads past the view into the kernel's ring. Unsafe.
P.wrap = `(module
${HEAD()}
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32) (local $off i32)
    i32.const 16
    i32.load8_u
    local.set $off
    local.get $off
    local.get $len
    i32.const 4
    i32.sub
    i32.le_u
    if
      i32.const 0
      local.get $off
      i32.load offset=16
      call $map_add
    end
    i32.const 1))`;

// spin: a loop that never ends.
P.spin = `(module
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32)
    loop $forever
      br $forever
    end
    i32.const 1))`;

// count to n: a loop with a constant bound, safe and terminating; the verifier's work grows with n.
P.countTo = (n) => `(module
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32) (local $i i32)
    loop $next
      local.get $i
      i32.const 1
      i32.add
      local.tee $i
      i32.const ${n}
      i32.lt_u
      br_if $next
    end
    local.get $i))`;
P.long = P.countTo(100000);

// echo: copy the first 8 payload bytes to scratch and emit them; a helper whose arguments the verifier checks.
P.echo = `(module
${HEAD(['emit'])}
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32)
    i32.const 1024
    i32.const 16
    i32.load
    i32.store
    i32.const 1028
    i32.const 20
    i32.load
    i32.store
    i32.const 1024
    i32.const 8
    call $emit
    i32.const 1))`;

// flood: emit len × 8 bytes of scratch: up to 896 bytes, more than the scratch area holds. Rejected.
P.flood = `(module
${HEAD(['emit'])}
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32)
    i32.const 1024
    local.get $len
    i32.const 8
    i32.mul
    call $emit
    i32.const 1))`;

// Chapter 11's compiled filters as Sieve extensions: the generated body inside run(len). With `param`, the bounds
// check of byte[…] compares with the parameter len instead of the len field in the view.
P.fromFilter = (src, { param = false } = {}) => {
  const F = require('book:lib/filter11');
  const f = F.parse(src);
  let body = F.compileBody(f.root, f.params);
  if (param) body = body.map((l, i, a) => (l === `i32.const ${F.FIELD.len}` && a[i + 1] === 'i32.load' && a[i - 1] === 'local.tee $i' ? 'local.get $len' : l)).filter((l, i, a) => !(l === 'i32.load' && a[i - 1] === 'local.get $len'));
  return `(module\n  (memory 1)\n  (func $run (export "run") (param $len i32) (result i32) (local $i i32)\n${body.map((l) => '    ' + l).join('\n')}))`;
};

// attacker: an OS-4 client that writes two bytes to the console, 0x80 and 0: a message whose payload is shorter
// than 4 bytes and whose first byte points 128 bytes ahead, the input that makes `wrap` read outside the view.
P.attacker = `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00\\80\\00")
  (func $start (export "_start")
    i32.const 0
    i32.const 0
    i32.const 6
    i32.const 64
    i32.const 64
    call $call
    drop))`;

P.NAMES = ['count', 'sum', 'word', 'wrap', 'spin', 'long', 'echo', 'flood'];
module.exports = P;
