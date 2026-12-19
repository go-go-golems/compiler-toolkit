// lib/programs-18.js — the guest programs of Chapter 18. wc is Chapter 16's (lib/programs-16.js); tally does the same
// work as a set of ticks: the kernel calls its export tick() until it returns 0, and between two ticks its whole
// state is in its memory and its exported globals, so that an engine that cannot show its stack can still give it up.
const P16 = require('book:lib/programs-16');
const P = {};
P.wc = P16.wc;

// tally(path, k): like wc, as ticks. State: $h (the handle), $lines, $bytes and $state (0: open, 1: read, 2: done).
// It imports putc, open, read and close in the same order as wc, so its $num is byte for byte wc's.
P.tally = (path = '/home/ada/log.txt', k = 32) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "open" (func $open (param i32 i32) (result i32)))
  (import "os" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "os" "close" (func $close (param i32) (result i32)))
  (memory (export "memory") 1)
  (global $h (export "h") (mut i32) (i32.const 0))
  (global $lines (export "lines") (mut i32) (i32.const 0))
  (global $bytes (export "bytes") (mut i32) (i32.const 0))
  (global $state (export "state") (mut i32) (i32.const 0))
  (data (i32.const 0) "${path}")
  (func $num (param $v i32) (local $p i32)
    i32.const 128
    local.set $p
    loop $digit
      local.get $p
      i32.const 1
      i32.sub
      local.tee $p
      local.get $v
      i32.const 10
      i32.rem_u
      i32.const 48
      i32.add
      i32.store8
      local.get $v
      i32.const 10
      i32.div_u
      local.tee $v
      br_if $digit
    end
    block $done
      loop $out
        local.get $p
        i32.const 128
        i32.ge_u
        br_if $done
        local.get $p
        i32.load8_u
        call $putc
        local.get $p
        i32.const 1
        i32.add
        local.set $p
        br $out
      end
    end)
  (func $tick (export "tick") (result i32) (local $n i32) (local $i i32)
    global.get $state
    i32.eqz
    if
      i32.const 0
      i32.const ${path.length}
      call $open
      global.set $h
      i32.const 1
      global.set $state
      i32.const 1
      return
    end
    global.get $h
    i32.const 256
    i32.const ${k}
    call $read
    local.tee $n
    i32.const 0
    i32.le_s
    if
      global.get $h
      call $close
      drop
      i32.const 10
      call $putc
      global.get $lines
      call $num
      i32.const 32
      call $putc
      global.get $bytes
      call $num
      i32.const 10
      call $putc
      i32.const 2
      global.set $state
      i32.const 0
      return
    end
    global.get $bytes
    local.get $n
    i32.add
    global.set $bytes
    block $scanned
      loop $scan
        local.get $i
        local.get $n
        i32.ge_u
        br_if $scanned
        local.get $i
        i32.const 256
        i32.add
        i32.load8_u
        i32.const 10
        i32.eq
        global.get $lines
        i32.add
        global.set $lines
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $scan
      end
    end
    i32.const 46
    call $putc
    i32.const 1))`;

module.exports = P;
