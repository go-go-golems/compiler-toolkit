// lib/programs.js — the guest programs of Part I, in WAT. Chapters quote them; sketches, figures and checks run them.
// The check scripts require each chapter listing to match the text here exactly.
const P = {};

// OS-0's first program: write the bytes of a string to the console, one call of putc per byte.
P.hello = `(module
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (data (i32.const 0) "hello\\n")
  (func $start (export "_start") (local $p i32) (local $c i32)
    block $done
      loop $next
        local.get $p
        i32.load8_u
        local.tee $c
        i32.eqz
        br_if $done
        local.get $c
        call $putc
        local.get $p
        i32.const 1
        i32.add
        local.set $p
        br $next
      end
    end))`;

// Read the console until getc returns -1, and write each byte back with lowercase letters made uppercase.
P.upper = `(module
  (import "os" "getc" (func $getc (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start") (local $c i32)
    block $done
      loop $next
        call $getc
        local.tee $c
        i32.const 0
        i32.lt_s
        br_if $done
        local.get $c
        i32.const 97
        i32.sub
        i32.const 26
        i32.lt_u
        if
          local.get $c
          i32.const 32
          i32.sub
          local.set $c
        end
        local.get $c
        call $putc
        br $next
      end
    end))`;

// A program that never returns: the monitor cannot get control back by itself.
P.spin = `(module
  (func $start (export "_start")
    loop $forever
      br $forever
    end))`;

// A program that reads past the end of its memory: the engine stops it with a trap.
P.oob = `(module
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start")
    i32.const 72
    call $putc
    i32.const 65536
    i32.load8_u
    call $putc))`;

// Modules that the validator must reject, each for one reason (Chapter 1, §1.5).
P.invalid = {
  underflow: `(module
  (func $f (export "f") (result i32)
    i32.const 1
    i32.add))`,
  leftover: `(module
  (func $f (export "f") (result i32)
    i32.const 1
    i32.const 2))`,
  depth: `(module
  (func $f (export "f")
    block
      br 2
    end))`,
  nomemory: `(module
  (func $f (export "f") (result i32)
    i32.const 0
    i32.load))`,
  ifresult: `(module
  (func $f (export "f") (param $x i32) (result i32)
    local.get $x
    if (result i32)
      i32.const 1
    end))`,
  callargs: `(module
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start")
    call $putc))`,
};



// Chapter 2: one function in three shapes, a loop, and a loop that reads memory.
P.priority = `(module
  (func $priority (export "priority") (param $wait i32) (param $cap i32) (result i32)
    local.get $wait
    local.get $cap
    local.get $wait
    local.get $cap
    i32.lt_u
    select))`;

// clamp(x, lo, hi): t = max(x, lo), then min(t, hi). local.set changes which value $t names; it computes nothing.
P.clamp = `(module
  (func $clamp (export "clamp") (param $x i32) (param $lo i32) (param $hi i32) (result i32) (local $t i32)
    local.get $x
    local.get $lo
    local.get $x
    local.get $lo
    i32.gt_s
    select
    local.set $t
    local.get $t
    local.get $hi
    local.get $t
    local.get $hi
    i32.lt_s
    select))`;

// sum(n) = n + (n − 1) + … + 1: the loop of §2.3.
P.sum = `(module
  (func $sum (export "sum") (param $n i32) (result i32) (local $acc i32)
    block $done
      loop $top
        local.get $n
        i32.eqz
        br_if $done
        local.get $acc
        local.get $n
        i32.add
        local.set $acc
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $top
      end
    end
    local.get $acc))`;

// total(p, n): the sum of n 32-bit words starting at address p. Its data: 5, 7 and 9 at address 16.
P.total = `(module
  (memory (export "memory") 1)
  (data (i32.const 16) "\\05\\00\\00\\00\\07\\00\\00\\00\\09\\00\\00\\00")
  (func $total (export "total") (param $p i32) (param $n i32) (result i32) (local $acc i32)
    block $done
      loop $top
        local.get $n
        i32.eqz
        br_if $done
        local.get $acc
        local.get $p
        i32.load
        i32.add
        local.set $acc
        local.get $p
        i32.const 4
        i32.add
        local.set $p
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $top
      end
    end
    local.get $acc))`;
module.exports = P;
