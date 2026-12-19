// lib/programs-04.js — the guest programs of Chapter 4, in WAT (flat form, one instruction per line, no comment lines
// inside functions, so that line i of a function is the instruction at pc i). Chapter 4 runs them under the bounds-check
// pass (lib/sfi.js) and under the process layer (lib/proc4.js); checks/04-processes.js asserts every number.
const P = {};

// Read the console into memory, sort the bytes by insertion sort, write them back: loads and stores in every loop.
P.sort = `(module
  (import "os" "getc" (func $getc (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $n i32) (local $i i32) (local $j i32) (local $c i32)
    block $read
      loop $more
        call $getc
        local.tee $c
        i32.const 0
        i32.lt_s
        br_if $read
        local.get $n
        local.get $c
        i32.store8
        local.get $n
        i32.const 1
        i32.add
        local.set $n
        br $more
      end
    end
    i32.const 1
    local.set $i
    block $sorted
      loop $outer
        local.get $i
        local.get $n
        i32.ge_u
        br_if $sorted
        local.get $i
        i32.load8_u
        local.set $c
        local.get $i
        local.set $j
        block $placed
          loop $inner
            local.get $j
            i32.eqz
            br_if $placed
            local.get $j
            i32.const 1
            i32.sub
            i32.load8_u
            local.get $c
            i32.le_u
            br_if $placed
            local.get $j
            local.get $j
            i32.const 1
            i32.sub
            i32.load8_u
            i32.store8
            local.get $j
            i32.const 1
            i32.sub
            local.set $j
            br $inner
          end
        end
        local.get $j
        local.get $c
        i32.store8
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $outer
      end
    end
    i32.const 0
    local.set $i
    block $written
      loop $out
        local.get $i
        local.get $n
        i32.ge_u
        br_if $written
        local.get $i
        i32.load8_u
        call $putc
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $out
      end
    end))`;

// A program with a bug: it means to clear a 256-byte buffer and clears 512 bytes. Then it writes "!".
P.stray = `(module
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $p i32)
    block $done
      loop $next
        local.get $p
        i32.const 512
        i32.ge_u
        br_if $done
        local.get $p
        i32.const 0
        i32.store8
        local.get $p
        i32.const 1
        i32.add
        local.set $p
        br $next
      end
    end
    i32.const 33
    call $putc))`;

// Programs that pass the kernel a pointer export their memory, so that the kernel can read it on either engine.

// The process layer's first parent: it spawns two children, waits for the second one first, then for the first,
// and writes both exit statuses as digits.
P.parent = `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "proc" "spawn" (func $spawn (param i32 i32) (result i32)))
  (import "proc" "wait" (func $wait (param i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "child")
  (func $start (export "_start") (local $a i32) (local $b i32)
    i32.const 0
    i32.const 5
    call $spawn
    local.set $a
    i32.const 0
    i32.const 5
    call $spawn
    local.set $b
    local.get $b
    call $wait
    local.set $b
    local.get $a
    call $wait
    local.set $a
    local.get $b
    i32.const 48
    i32.add
    call $putc
    local.get $a
    i32.const 48
    i32.add
    call $putc
    i32.const 10
    call $putc))`;

// A child: it writes "child N" (N its process id) and exits with status N.
P.child = `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "proc" "getpid" (func $getpid (result i32)))
  (import "proc" "exit" (func $exit (param i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "child ")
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
    end
    call $getpid
    i32.const 48
    i32.add
    call $putc
    i32.const 10
    call $putc
    call $getpid
    call $exit))`;

// Spawn copies of "nop" until the kernel refuses, then exit with status 0. The kernel's table says how many fit.
P.spawner = `(module
  (import "proc" "spawn" (func $spawn (param i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "nop")
  (func $start (export "_start")
    block $full
      loop $again
        i32.const 0
        i32.const 3
        call $spawn
        i32.const 0
        i32.lt_s
        br_if $full
        br $again
      end
    end))`;

// The smallest process: it returns at once.
P.nop = `(module
  (memory 1)
  (func $start (export "_start")))`;

// A parent of two: it spawns stray, then hello, and waits for stray first. With all three in one memory (§4.6),
// stray's bug reaches the region the kernel gave hello.
P.neighbors = `(module
  (import "proc" "spawn" (func $spawn (param i32 i32) (result i32)))
  (import "proc" "wait" (func $wait (param i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "strayhello")
  (func $start (export "_start") (local $s i32) (local $h i32)
    i32.const 0
    i32.const 5
    call $spawn
    local.set $s
    i32.const 5
    i32.const 5
    call $spawn
    local.set $h
    local.get $s
    call $wait
    drop
    local.get $h
    call $wait
    drop))`;

module.exports = P;
