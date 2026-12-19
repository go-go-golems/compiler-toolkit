// lib/programs-07.js — the guest programs of Chapter 7. `sparse` uses two addresses 16 MiB apart; `forker` fills four
// pages, forks, and has parent and child each change a different page; `touch(n, k)` fills n pages and has the child
// the parent write k of them after the fork; `list` builds a linked list in memory from os.alloc and walks it.
const P = {};

// Write a byte at the bottom and one near the top of a 16 MiB address space, read both back and print them.
P.sparse = `(module
  (import "os" "putc" (func $putc (param i32)))
  (memory 256)
  (func $start (export "_start")
    i32.const 16
    i32.const 104
    i32.store8
    i32.const 16711696
    i32.const 105
    i32.store8
    i32.const 16
    i32.load8_u
    call $putc
    i32.const 16711696
    i32.load8_u
    call $putc
    i32.const 10
    call $putc))`;

// Fill four pages with the letters A to D, one at the start of each page, then fork. The child changes page 2 to x,
// the parent changes page 3 to y, and each prints the four letters.
P.forker = `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "fork" (func $fork (result i32)))
  (memory 4)
  (func $start (export "_start") (local $p i32)
    i32.const 0
    i32.const 65
    i32.store8
    i32.const 65536
    i32.const 66
    i32.store8
    i32.const 131072
    i32.const 67
    i32.store8
    i32.const 196608
    i32.const 68
    i32.store8
    call $fork
    i32.eqz
    if
      i32.const 131072
      i32.const 120
      i32.store8
    else
      i32.const 196608
      i32.const 121
      i32.store8
    end
    block $done
      loop $next
        local.get $p
        i32.load8_u
        call $putc
        local.get $p
        i32.const 65536
        i32.add
        local.tee $p
        i32.const 262144
        i32.ge_u
        br_if $done
        br $next
      end
    end
    i32.const 10
    call $putc))`;

// touch(n, k): write one byte in each of n pages and fork; the child ends at once, and the parent writes one byte in
// each of its first k pages.
P.touch = (n = 8, k = 2) => `(module
  (import "os" "fork" (func $fork (result i32)))
  (memory ${n})
  (func $start (export "_start") (local $p i32)
    block $filled
      loop $fill
        local.get $p
        i32.const ${n * 65536}
        i32.ge_u
        br_if $filled
        local.get $p
        i32.const 1
        i32.store8
        local.get $p
        i32.const 65536
        i32.add
        local.set $p
        br $fill
      end
    end
    call $fork
    i32.eqz
    br_if 0
    i32.const 0
    local.set $p
    block $written
      loop $write
        local.get $p
        i32.const ${k * 65536}
        i32.ge_u
        br_if $written
        local.get $p
        i32.const 2
        i32.store8
        local.get $p
        i32.const 65536
        i32.add
        local.set $p
        br $write
      end
    end))`;

// list: allocate n nodes of 8 bytes with os.alloc (value at offset 0, next at offset 4), link them into a list
// holding n, n − 1, …, 1, then walk the list, return the sum of its values and free every node. Its entry is walk.
P.list = (n = 100) => `(module
  (import "os" "alloc" (func $alloc (param i32) (result i32)))
  (import "os" "free" (func $free (param i32)))
  (memory 1)
  (func $walk (export "walk") (result i32) (local $i i32) (local $head i32) (local $node i32) (local $sum i32)
    block $built
      loop $build
        local.get $i
        i32.const ${n}
        i32.ge_u
        br_if $built
        i32.const 8
        call $alloc
        local.tee $node
        local.get $i
        i32.const 1
        i32.add
        local.tee $i
        i32.store
        local.get $node
        local.get $head
        i32.store offset=4
        local.get $node
        local.set $head
        br $build
      end
    end
    block $walked
      loop $walk
        local.get $head
        i32.eqz
        br_if $walked
        local.get $sum
        local.get $head
        i32.load
        i32.add
        local.set $sum
        local.get $head
        local.get $head
        i32.load offset=4
        local.set $head
        call $free
        br $walk
      end
    end
    local.get $sum))`;

module.exports = P;
