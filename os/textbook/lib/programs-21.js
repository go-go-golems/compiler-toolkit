// lib/programs-21.js — the guest functions of Chapter 21. Each is a serverless function: an optional export `init`
// that the platform runs once per instance, and an export `handle` that serves one request, reading the request body
// with os.getc (−1 at its end) and writing the response with os.putc.
const P = {};

// Tenant ada: a checksum service. init builds the 256-entry CRC-32 table at address 1024 (about 39,000 steps);
// handle runs the input through the table and prints the checksum as 8 hex digits.
P.crc = `(module
  (import "os" "getc" (func $getc (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (data (i32.const 0) "0123456789abcdef")
  (func $init (export "init") (local $n i32) (local $c i32) (local $k i32)
    loop $entry
      local.get $n
      local.set $c
      i32.const 8
      local.set $k
      loop $bit
        local.get $c
        i32.const 1
        i32.shr_u
        i32.const 0
        local.get $c
        i32.const 1
        i32.and
        i32.sub
        i32.const 0xedb88320
        i32.and
        i32.xor
        local.set $c
        local.get $k
        i32.const 1
        i32.sub
        local.tee $k
        br_if $bit
      end
      local.get $n
      i32.const 2
      i32.shl
      local.get $c
      i32.store offset=1024
      local.get $n
      i32.const 1
      i32.add
      local.tee $n
      i32.const 256
      i32.lt_u
      br_if $entry
    end)
  (func $handle (export "handle") (local $c i32) (local $b i32) (local $i i32)
    i32.const -1
    local.set $c
    block $done
      loop $next
        call $getc
        local.tee $b
        i32.const 0
        i32.lt_s
        br_if $done
        local.get $c
        local.get $b
        i32.xor
        i32.const 255
        i32.and
        i32.const 2
        i32.shl
        i32.load offset=1024
        local.get $c
        i32.const 8
        i32.shr_u
        i32.xor
        local.set $c
        br $next
      end
    end
    local.get $c
    i32.const -1
    i32.xor
    local.set $c
    i32.const 28
    local.set $i
    loop $digit
      local.get $c
      local.get $i
      i32.shr_u
      i32.const 15
      i32.and
      i32.load8_u
      call $putc
      local.get $i
      i32.const 4
      i32.sub
      local.tee $i
      i32.const 0
      i32.ge_s
      br_if $digit
    end
    i32.const 10
    call $putc))`;

// Tenant bob: a greeting service with a bug that only reuse exposes. handle copies the request into a buffer at
// address 64 and prints "hello, " and the buffer up to its first zero byte. It never writes a terminating zero, so
// an instance that served a longer request before still holds that request's tail. It has no init.
P.greet = `(module
  (import "os" "getc" (func $getc (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (data (i32.const 0) "hello, ")
  (func $handle (export "handle") (local $i i32) (local $b i32)
    block $read
      loop $next
        call $getc
        local.tee $b
        i32.const 0
        i32.lt_s
        br_if $read
        local.get $i
        local.get $b
        i32.store8 offset=64
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $next
      end
    end
    i32.const 0
    local.set $i
    loop $greeting
      local.get $i
      i32.load8_u
      call $putc
      local.get $i
      i32.const 1
      i32.add
      local.tee $i
      i32.const 7
      i32.lt_u
      br_if $greeting
    end
    i32.const 0
    local.set $i
    block $end
      loop $name
        local.get $i
        i32.load8_u offset=64
        local.tee $b
        i32.eqz
        br_if $end
        local.get $b
        call $putc
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $name
      end
    end
    i32.const 10
    call $putc))`;

// Tenant eve: a batch job. The request body is a decimal number n; handle counts down from n and prints "ok".
// It costs about 8n steps, so a large n runs into the platform's per-request fuel limit.
P.work = `(module
  (import "os" "getc" (func $getc (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (func $handle (export "handle") (local $n i32) (local $b i32)
    block $parsed
      loop $digit
        call $getc
        local.tee $b
        i32.const 0
        i32.lt_s
        br_if $parsed
        local.get $n
        i32.const 10
        i32.mul
        local.get $b
        i32.const 48
        i32.sub
        i32.add
        local.set $n
        br $digit
      end
    end
    block $done
      loop $count
        local.get $n
        i32.eqz
        br_if $done
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $count
      end
    end
    i32.const 111
    call $putc
    i32.const 107
    call $putc
    i32.const 10
    call $putc))`;

module.exports = P;
