// lib/programs-06.js — the guest programs and scheduling policies of Chapter 6, in WAT.
// Processes: job (a CPU-bound loop of n iterations), chat (sleeps, then answers with a short burst), fib (recursion,
// for the function-entry checks of the fuel pass). Policies: small modules that export memory and pick(n, r), and
// optionally slice(weight); OS-3 (lib/os3.js) validates them, loads them and calls them to choose the next process.
const P = {};

// job(letter, n): count n down to zero, then write one letter. It takes 8n + 10 steps.
P.job = (letter = 'A', n = 100) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start") (local $i i32)
    i32.const ${n}
    local.set $i
    block $done
      loop $work
        local.get $i
        i32.eqz
        br_if $done
        local.get $i
        i32.const 1
        i32.sub
        local.set $i
        br $work
      end
    end
    i32.const ${letter.charCodeAt(0)}
    call $putc))`;

// chat(letter, k, work, nap): k times, sleep for nap steps (waiting for a request), then compute for `work`
// iterations and write one letter (the answer).
P.chat = (letter = 'C', k = 5, work = 2, nap = 150) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "sleep" (func $sleep (param i32)))
  (func $start (export "_start") (local $k i32) (local $i i32)
    i32.const ${k}
    local.set $k
    block $done
      loop $request
        local.get $k
        i32.eqz
        br_if $done
        i32.const ${nap}
        call $sleep
        i32.const ${work}
        local.set $i
        block $answered
          loop $work
            local.get $i
            i32.eqz
            br_if $answered
            local.get $i
            i32.const 1
            i32.sub
            local.set $i
            br $work
          end
        end
        i32.const ${letter.charCodeAt(0)}
        call $putc
        local.get $k
        i32.const 1
        i32.sub
        local.set $k
        br $request
      end
    end))`;

// fib(n) by the doubly recursive definition: every call is a function entry.
P.fib = `(module
  (func $fib (export "fib") (param $n i32) (result i32)
    local.get $n
    i32.const 2
    i32.lt_u
    if (result i32)
      local.get $n
    else
      local.get $n
      i32.const 1
      i32.sub
      call $fib
      local.get $n
      i32.const 2
      i32.sub
      call $fib
      i32.add
    end))`;

// A policy reads a table of n runnable processes at address 0, in run-queue order (the longest-waiting first),
// 16 bytes per process: pid (offset 0), weight (4), steps run so far (8), steps waited since it was last runnable (12).
// pick(n, r) returns an index 0…n−1; r is a random number from the kernel. Round-robin is "return 0".

// Strict priority: the first process of the highest weight. Equal weights take turns, because the table is in
// run-queue order. A runnable process of higher weight always wins, so a lower one can wait forever.
P.priority = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32) (local $i i32) (local $best i32)
    i32.const 1
    local.set $i
    block $done
      loop $scan
        local.get $i
        local.get $n
        i32.ge_u
        br_if $done
        local.get $i
        i32.const 16
        i32.mul
        i32.load offset=4
        local.get $best
        i32.const 16
        i32.mul
        i32.load offset=4
        i32.gt_u
        if
          local.get $i
          local.set $best
        end
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $scan
      end
    end
    local.get $best))`;

// Lottery: each process holds as many tickets as its weight. Draw ticket r mod total and return its holder.
P.lottery = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32) (local $i i32) (local $total i32)
    block $counted
      loop $count
        local.get $i
        local.get $n
        i32.ge_u
        br_if $counted
        local.get $total
        local.get $i
        i32.const 16
        i32.mul
        i32.load offset=4
        i32.add
        local.set $total
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $count
      end
    end
    local.get $r
    local.get $total
    i32.rem_u
    local.set $r
    i32.const 0
    local.set $i
    block $found
      loop $draw
        local.get $r
        local.get $i
        i32.const 16
        i32.mul
        i32.load offset=4
        i32.sub
        local.tee $r
        i32.const 0
        i32.lt_s
        br_if $found
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $draw
      end
    end
    local.get $i))`;

// Stride: pass = steps run × 1024 / weight; the smallest pass runs (the first, on a tie).
P.stride = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32) (local $i i32) (local $best i32) (local $pass i32) (local $min i32)
    i32.const -1
    local.set $min
    block $done
      loop $scan
        local.get $i
        local.get $n
        i32.ge_u
        br_if $done
        local.get $i
        i32.const 16
        i32.mul
        i32.load offset=8
        i32.const 1024
        i32.mul
        local.get $i
        i32.const 16
        i32.mul
        i32.load offset=4
        i32.div_u
        local.tee $pass
        local.get $min
        i32.lt_u
        if
          local.get $pass
          local.set $min
          local.get $i
          local.set $best
        end
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $scan
      end
    end
    local.get $best))`;

// Weighted slices: the run-queue head runs, for a slice chosen from its weight. This is compiler-toolkit's
// apps/scx/examples/weighted.js (sliceNs) translated by hand, with steps in place of nanoseconds.
P.weighted = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32)
    i32.const 0)
  (func $slice (export "slice") (param $weight i32) (result i32)
    local.get $weight
    i32.const 100
    i32.lt_u
    if (result i32)
      i32.const 25
    else
      i32.const 50
      i32.const 100
      local.get $weight
      i32.const 100
      i32.eq
      select
    end))`;

// Two broken policies for the watchdog: one never returns, one returns an index past the end of the table.
P.forever = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32)
    loop $again
      br $again
    end
    i32.const 0))`;

P.beyond = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32)
    local.get $n))`;

module.exports = P;
