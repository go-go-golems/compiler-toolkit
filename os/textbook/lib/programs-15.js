// lib/programs-15.js — the guest programs of Chapter 15. The check script requires each listing in the chapter to
// equal the text here. Part I's hello and upper come from lib/programs.js.
const P = {};

// Decimal printing, shared by the programs that report a number: digits are written backwards below address 16,
// then sent to putc in order, then a newline.
const PRINT = `  (func $print (param $v i32) (local $p i32)
    i32.const 16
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
    block $out
      loop $emit
        local.get $p
        i32.const 16
        i32.eq
        br_if $out
        local.get $p
        i32.load8_u
        call $putc
        local.get $p
        i32.const 1
        i32.add
        local.set $p
        br $emit
      end
    end
    i32.const 10
    call $putc)`;

// race: count loop iterations until `budget` milliseconds have passed on os.time, then print the count.
P.race = (budget = 5) => `(module
  (import "os" "time" (func $time (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $end i32) (local $n i32)
    call $time
    i32.const ${budget}
    i32.add
    local.set $end
    block $done
      loop $work
        call $time
        local.get $end
        i32.ge_s
        br_if $done
        local.get $n
        i32.const 1
        i32.add
        local.set $n
        br $work
      end
    end
    local.get $n
    call $print)
${PRINT})`;

// echo: one read of standard input into a buffer at address 64, then each byte back through putc.
P.echo = `(module
  (import "os" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory (export "memory") 1)
  (func $start (export "_start") (local $n i32) (local $p i32)
    i32.const 0
    i32.const 64
    i32.const 32
    call $read
    local.set $n
    block $done
      loop $next
        local.get $p
        local.get $n
        i32.ge_s
        br_if $done
        local.get $p
        i32.const 64
        i32.add
        i32.load8_u
        call $putc
        local.get $p
        i32.const 1
        i32.add
        local.set $p
        br $next
      end
    end))`;

// deep: recurse until the engine runs out of stack, writing the depth reached to address 0 at every level.
P.deep = `(module
  (memory (export "memory") 1)
  (func $down (param $d i32)
    i32.const 0
    local.get $d
    i32.store
    local.get $d
    i32.const 1
    i32.add
    call $down)
  (func $start (export "_start")
    i32.const 1
    call $down))`;

module.exports = P;
