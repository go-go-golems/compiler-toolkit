// lib/programs-22.js — the scheduling policies Chapter 22 checks. Each is an OS-3-style loaded policy (Chapter 6): a
// module with no imports that exports its memory and pick(n, r) → index. The kernel writes a table of the n runnable
// processes at address 0, in run-queue order (the longest-waiting first), 16 bytes each: pid, weight, run, wait.
// Chapter 22's model counts run and wait in slices.
const P = {};

// Round-robin: always the head of the run queue.
P.rr = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32)
    i32.const 0))`;

// Priority: the first process with the largest weight. Deliberately wrong: a heavy process that never blocks keeps
// every lighter one waiting forever.
P.priority = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32) (local $i i32) (local $best i32)
    i32.const 1
    local.set $i
    block $done
      loop $next
        local.get $i
        local.get $n
        i32.ge_u
        br_if $done
        local.get $i
        i32.const 4
        i32.shl
        i32.load offset=4
        local.get $best
        i32.const 4
        i32.shl
        i32.load offset=4
        i32.gt_s
        if
          local.get $i
          local.set $best
        end
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $next
      end
    end
    local.get $best))`;

// Priority with aging: the first process with the largest weight + 100 × wait. A process that waits gains 100 per
// slice, so it eventually outranks any heavier process.
P.aging = `(module
  (memory (export "memory") 1)
  (func $score (param $i i32) (result i32)
    local.get $i
    i32.const 4
    i32.shl
    i32.load offset=4
    local.get $i
    i32.const 4
    i32.shl
    i32.load offset=12
    i32.const 100
    i32.mul
    i32.add)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32) (local $i i32) (local $best i32)
    i32.const 1
    local.set $i
    block $done
      loop $next
        local.get $i
        local.get $n
        i32.ge_u
        br_if $done
        local.get $i
        call $score
        local.get $best
        call $score
        i32.gt_s
        if
          local.get $i
          local.set $best
        end
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $next
      end
    end
    local.get $best))`;

module.exports = P;
