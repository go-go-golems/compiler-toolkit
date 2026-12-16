// lib/programs-20.js — the guest programs of Chapter 20 (OS-11 Amber), in WAT. None of them does anything to save
// itself: what survives a restart is decided by the kernel. They use the console (os.putc) and channels:
//   os.send(h, v)      put the value v on the outgoing channel named by handle h
//   os.recv(h) → v     take the next value from the incoming channel h, waiting until there is one
const P = {};

// Print the alphabet slowly: a busy loop of 40 rounds between letters. The index of the next letter lives in linear
// memory at address 0, so it is part of what a checkpoint saves.
P.count = `(module
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $j i32)
    loop $letter
      i32.const 0
      local.set $j
      loop $busy
        local.get $j
        i32.const 1
        i32.add
        local.tee $j
        i32.const 40
        i32.lt_u
        br_if $busy
      end
      i32.const 0
      i32.load
      i32.const 97
      i32.add
      call $putc
      i32.const 0
      i32.const 0
      i32.load
      i32.const 1
      i32.add
      i32.store
      i32.const 0
      i32.load
      i32.const 26
      i32.lt_u
      br_if $letter
    end))`;

// Send the letters A to T on the channel of handle 0, with a busy loop of 60 rounds before each.
P.producer = `(module
  (import "os" "send" (func $send (param i32 i32)))
  (func $start (export "_start") (local $c i32) (local $j i32)
    i32.const 65
    local.set $c
    loop $next
      i32.const 0
      local.set $j
      loop $busy
        local.get $j
        i32.const 1
        i32.add
        local.tee $j
        i32.const 60
        i32.lt_u
        br_if $busy
      end
      i32.const 0
      local.get $c
      call $send
      local.get $c
      i32.const 1
      i32.add
      local.tee $c
      i32.const 85
      i32.lt_u
      br_if $next
    end))`;

// Receive twenty values on the channel of handle 0, print each, and keep their sum at address 0.
P.consumer = `(module
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $v i32) (local $n i32)
    loop $next
      i32.const 0
      call $recv
      local.tee $v
      call $putc
      i32.const 0
      i32.const 0
      i32.load
      local.get $v
      i32.add
      i32.store
      local.get $n
      i32.const 1
      i32.add
      local.tee $n
      i32.const 20
      i32.lt_u
      br_if $next
    end))`;

// One of two bank accounts. The balance lives at address 0 and starts at `balance` (below 256). Each round the account
// sends 30 per cent of its balance to the other account on handle 0, then waits for the other's payment on handle 1
// and adds it. Money is only moved, never made, so the two balances and the payments in flight keep their total.
P.bank = (balance = 50) => `(module
  (import "os" "send" (func $send (param i32 i32)))
  (import "os" "recv" (func $recv (param i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\${balance.toString(16).padStart(2, '0')}")
  (func $start (export "_start") (local $pay i32)
    loop $round
      i32.const 0
      i32.load
      i32.const 3
      i32.mul
      i32.const 10
      i32.div_u
      local.set $pay
      i32.const 0
      i32.const 0
      i32.load
      local.get $pay
      i32.sub
      i32.store
      i32.const 0
      local.get $pay
      call $send
      i32.const 0
      i32.const 0
      i32.load
      i32.const 1
      call $recv
      i32.add
      i32.store
      br $round
    end))`;

// Pre-initialization. The function exported as wizer.initialize builds a 256-byte ROT13 table at address 256;
// _start reads the console and writes every byte through the table. Before the table exists _start builds it itself,
// so the module also works without pre-initialization. The flag at address 0 says whether the table is built.
P.rot13 = `(module
  (import "os" "getc" (func $getc (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $init (export "wizer.initialize") (local $c i32) (local $v i32)
    loop $fill
      local.get $c
      local.set $v
      local.get $c
      i32.const 97
      i32.sub
      i32.const 26
      i32.lt_u
      if
        local.get $c
        i32.const 84
        i32.sub
        i32.const 26
        i32.rem_u
        i32.const 97
        i32.add
        local.set $v
      end
      local.get $c
      i32.const 65
      i32.sub
      i32.const 26
      i32.lt_u
      if
        local.get $c
        i32.const 52
        i32.sub
        i32.const 26
        i32.rem_u
        i32.const 65
        i32.add
        local.set $v
      end
      local.get $c
      local.get $v
      i32.store8 offset=256
      local.get $c
      i32.const 1
      i32.add
      local.tee $c
      i32.const 256
      i32.lt_u
      br_if $fill
    end
    i32.const 0
    i32.const 1
    i32.store)
  (func $start (export "_start") (local $c i32)
    i32.const 0
    i32.load
    i32.eqz
    if
      call $init
    end
    block $done
      loop $next
        call $getc
        local.tee $c
        i32.const 0
        i32.lt_s
        br_if $done
        local.get $c
        i32.load8_u offset=256
        call $putc
        br $next
      end
    end))`;

// An initialization that touches the world: Wizer, and OS-11's preinit, refuse it.
P.rot13io = P.rot13.replace(`    i32.const 0
    i32.const 1
    i32.store)`, `    i32.const 0
    i32.const 1
    i32.store
    i32.const 33
    call $putc)`);

module.exports = P;
