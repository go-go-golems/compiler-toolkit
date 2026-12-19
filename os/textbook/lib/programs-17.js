// lib/programs-17.js — the guest programs of Chapter 17, for OS-9 (lib/os9.js). They import from module "os":
// send(h, v), recv(h) → v, give(h, e), take(h) → handle, chan(ptr), close(h), putc(c), go(n), here() → n.
// The kernel installs a program's first channel ends at handles 0, 1, … before it starts.
const P = {};

// producer(n): send 1, 2, …, n on handle 0, then 0 to say it is done.
P.producer = (n = 10) => `(module
  (import "os" "send" (func $send (param i32 i32) (result i32)))
  (func $start (export "_start") (local $i i32)
    block $done
      loop $next
        local.get $i
        i32.const ${n}
        i32.ge_u
        br_if $done
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        i32.const 0
        local.get $i
        call $send
        drop
        br $next
      end
    end
    i32.const 0
    i32.const 0
    call $send
    drop))`;

// consumer: receive on handle 0 until 0 arrives, writing each value v as the letter 96 + v (1 is a, 2 is b, …).
P.consumer = `(module
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start") (local $v i32)
    block $done
      loop $next
        i32.const 0
        call $recv
        local.tee $v
        i32.eqz
        br_if $done
        local.get $v
        i32.const 96
        i32.add
        call $putc
        br $next
      end
    end))`;

// wanderer(k): like consumer, but after the k-th value it moves itself to beta with go(1), and writes the number
// of the node it then runs on (here()) as a digit before the remaining letters.
P.wanderer = (k = 5) => `(module
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "go" (func $go (param i32) (result i32)))
  (import "os" "here" (func $here (result i32)))
  (func $start (export "_start") (local $v i32) (local $n i32)
    block $done
      loop $next
        i32.const 0
        call $recv
        local.tee $v
        i32.eqz
        br_if $done
        local.get $v
        i32.const 96
        i32.add
        call $putc
        local.get $n
        i32.const 1
        i32.add
        local.tee $n
        i32.const ${k}
        i32.eq
        if
          i32.const 1
          call $go
          drop
          call $here
          i32.const 48
          i32.add
          call $putc
        end
        br $next
      end
    end))`;

// client(c): make a channel, give its output end to the server over handle 0, send the letter c on handle 0,
// then receive the answer on the channel's input end and write it. Before receiving, it tries to close the end it
// gave away and writes - if the kernel says it no longer has it (send-and-lose) and + if it still does.
P.client = (c = 'a') => `(module
  (import "os" "chan" (func $chan (param i32) (result i32)))
  (import "os" "give" (func $give (param i32 i32) (result i32)))
  (import "os" "send" (func $send (param i32 i32) (result i32)))
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (import "os" "close" (func $close (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start")
    i32.const 16
    call $chan
    drop
    i32.const 0
    i32.const 16
    i32.load
    call $give
    drop
    i32.const 0
    i32.const ${c.charCodeAt(0)}
    call $send
    drop
    i32.const 45
    i32.const 43
    i32.const 16
    i32.load
    call $close
    i32.const 0
    i32.lt_s
    select
    call $putc
    i32.const 20
    i32.load
    call $recv
    call $putc))`;

// server(n): n times, take an output end from handle 0, receive a letter on handle 0, send it back uppercase on
// the end it was given, and close that end.
P.server = (n = 1) => `(module
  (import "os" "take" (func $take (param i32) (result i32)))
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (import "os" "send" (func $send (param i32 i32) (result i32)))
  (import "os" "close" (func $close (param i32) (result i32)))
  (func $start (export "_start") (local $k i32) (local $r i32)
    block $done
      loop $next
        local.get $k
        i32.const ${n}
        i32.ge_u
        br_if $done
        i32.const 0
        call $take
        local.set $r
        local.get $r
        i32.const 0
        call $recv
        i32.const 32
        i32.sub
        call $send
        drop
        local.get $r
        call $close
        drop
        local.get $k
        i32.const 1
        i32.add
        local.set $k
        br $next
      end
    end))`;

// squares: a server that receives v on handle 0 and answers v × v on handle 1, until it receives 0.
P.squares = `(module
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (import "os" "send" (func $send (param i32 i32) (result i32)))
  (func $start (export "_start") (local $v i32)
    block $done
      loop $next
        i32.const 0
        call $recv
        local.tee $v
        i32.eqz
        br_if $done
        i32.const 1
        local.get $v
        local.get $v
        i32.mul
        call $send
        drop
        br $next
      end
    end))`;

// agent(k, travel): ask the squares server for 1², 2², …, k² (requests on handle 0, answers on handle 1) and print
// their sum. With travel = 1 it first goes to beta, where the server is, and comes back to alpha before printing.
P.agent = (k = 10, travel = 1) => `(module
  (import "os" "send" (func $send (param i32 i32) (result i32)))
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (import "os" "go" (func $go (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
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
  (func $start (export "_start") (local $i i32) (local $sum i32)
    i32.const ${travel}
    if
      i32.const 1
      call $go
      drop
    end
    block $done
      loop $next
        local.get $i
        i32.const ${k}
        i32.ge_u
        br_if $done
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        i32.const 0
        local.get $i
        call $send
        drop
        i32.const 1
        call $recv
        local.get $sum
        i32.add
        local.set $sum
        br $next
      end
    end
    i32.const 0
    i32.const 0
    call $send
    drop
    i32.const ${travel}
    if
      i32.const 0
      call $go
      drop
    end
    local.get $sum
    call $num
    i32.const 10
    call $putc))`;

module.exports = P;
