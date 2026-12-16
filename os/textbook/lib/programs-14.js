// lib/programs-14.js — the guest programs of Chapter 14: a meter service in three versions and its clients.
// The check script requires each listing in the chapter to equal the text here.
const P = {};

// meter, version 1: implements meter@1. Its state is two words: count at address 0, total at address 4.
P.meter1 = `(module
  (memory 1)
  (func $add (export "add") (param $x i32) (result i32)
    i32.const 0
    i32.const 0
    i32.load
    i32.const 1
    i32.add
    i32.store
    i32.const 4
    i32.const 4
    i32.load
    local.get $x
    i32.add
    i32.store
    i32.const 0
    i32.load)
  (func $total (export "total") (result i32)
    i32.const 4
    i32.load)
  (func $count (export "count") (result i32)
    i32.const 0
    i32.load))`;

// meter, version 2: implements meter@1 and meter@2. It keeps the largest sample, in a word inserted at address 4,
// so total moves to address 8.
P.meter2 = `(module
  (memory 1)
  (func $add (export "add") (param $x i32) (result i32)
    i32.const 0
    i32.const 0
    i32.load
    i32.const 1
    i32.add
    i32.store
    i32.const 8
    i32.const 8
    i32.load
    local.get $x
    i32.add
    i32.store
    i32.const 4
    local.get $x
    i32.const 4
    i32.load
    local.get $x
    i32.const 4
    i32.load
    i32.gt_s
    select
    i32.store
    i32.const 0
    i32.load)
  (func $total (export "total") (result i32)
    i32.const 8
    i32.load)
  (func $count (export "count") (result i32)
    i32.const 0
    i32.load)
  (func $peak (export "peak") (result i32)
    i32.const 4
    i32.load))`;

// meter, version 3: renames count to samples. It no longer implements meter@1.
P.meter3 = `(module
  (memory 1)
  (func $add (export "add") (param $x i32) (result i32)
    i32.const 0
    i32.const 0
    i32.load
    i32.const 1
    i32.add
    i32.store
    i32.const 0
    i32.load)
  (func $samples (export "samples") (result i32)
    i32.const 0
    i32.load))`;

// A client of meter@1: add each byte of its data as a sample, then ask for the total.
const client = (samples) => `(module
  (import "meter@1" "add" (func $add (param i32) (result i32)))
  (import "meter@1" "total" (func $total (result i32)))
  (memory 1)
  (data (i32.const 0) "${samples.map((s) => '\\' + s.toString(16).padStart(2, '0')).join('')}")
  (func $start (export "_start") (local $p i32)
    block $done
      loop $next
        local.get $p
        i32.const ${samples.length}
        i32.eq
        br_if $done
        local.get $p
        i32.load8_u
        call $add
        drop
        local.get $p
        i32.const 1
        i32.add
        local.set $p
        br $next
      end
    end
    call $total
    drop))`;
P.samplesA = [5, 3, 8, 2, 6, 4];
P.samplesB = [7, 1, 9, 2, 5, 3];
P.clientA = client(P.samplesA);
P.clientB = client(P.samplesB);

// A client of meter@2: one sample, then the largest sample so far.
P.clientC = `(module
  (import "meter@2" "add" (func $add (param i32) (result i32)))
  (import "meter@2" "peak" (func $peak (result i32)))
  (func $start (export "_start")
    i32.const 4
    call $add
    drop
    call $peak
    drop))`;

// The state transfer function that ships with meter version 2: count stays at 0, total moves from 4 to 8, and peak,
// which version 1 never kept, starts at 0.
P.meter1to2 = function meter1to2(from, to) {
  const count = from.i32(0), total = from.i32(4);
  to.i32(0, count);
  to.i32(4, 0);
  to.i32(8, total);
};
module.exports = P;
