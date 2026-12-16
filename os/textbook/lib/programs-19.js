// lib/programs-19.js — the guest programs of Chapter 19 (OS-10 Bazaar), in WAT. The chapter quotes them; its sketches,
// figures and check run them. Every program talks to the kernel through the cap.* imports of lib/os10.js:
//   cap.send(h, method, arg, c) → p   eventual send of (method, arg, capability c or -1) to handle h; p: a promise handle
//   cap.wait(p) → v                   suspend until p settles: its data value, 0 if it became a reference, -32 if broken
//   cap.make(tag) → h                 a new object served by this process; its messages arrive with this tag
//   cap.publish(h) → 0                make h this kernel's bootstrap object (export position 0 on every link)
//   cap.recv(buf) → 0                 suspend until a message arrives; write tag, method, arg, capability handle at buf
//   cap.reply(v, c) → 0               settle the current message's promise with data v, or with capability c if c >= 0
//   cap.drop(h) → 0                   forget a handle
const P = {};

// A client that walks a chain of directories on another kernel, `depth` lookups, then reads the last one and prints
// the byte it gets. The waiting version waits for every lookup; the pipelined one sends the next message straight to
// the promise. The two listings differ in the two lines marked by `pipelined`.
P.walk = ({ depth = 3, pipelined = false } = {}) => `(module
  (import "cap" "send" (func $send (param i32 i32 i32 i32) (result i32)))
  (import "cap" "wait" (func $wait (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start") (local $h i32) (local $n i32)
    i32.const ${depth}
    local.set $n
    block $done
      loop $next
        local.get $n
        i32.eqz
        br_if $done
        local.get $h
        i32.const 1
        i32.const 0
        i32.const -1
        call $send
${pipelined ? '        local.set $h' : `        local.tee $h
        call $wait
        drop`}
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $next
      end
    end
    local.get $h
    i32.const 2
    i32.const 0
    i32.const -1
    call $send
    call $wait
    call $putc))`;

// A directory server: nine objects, tags 0 to 8. Method 1 (lookup) on object k answers with object k+1; method 2
// (read) answers with the byte 'a' + k. Object 0 is published as the kernel's bootstrap object.
P.dirs = `(module
  (import "cap" "make" (func $make (param i32) (result i32)))
  (import "cap" "publish" (func $publish (param i32) (result i32)))
  (import "cap" "recv" (func $recv (param i32) (result i32)))
  (import "cap" "reply" (func $reply (param i32 i32) (result i32)))
  (memory 1)
  (func $start (export "_start") (local $k i32) (local $tag i32)
    loop $make
      local.get $k
      i32.const 4
      i32.mul
      local.get $k
      call $make
      i32.store
      local.get $k
      i32.const 1
      i32.add
      local.tee $k
      i32.const 9
      i32.lt_u
      br_if $make
    end
    i32.const 0
    i32.load
    call $publish
    drop
    loop $serve
      i32.const 64
      call $recv
      drop
      i32.const 64
      i32.load
      local.set $tag
      i32.const 68
      i32.load
      i32.const 1
      i32.eq
      if
        i32.const 0
        local.get $tag
        i32.const 1
        i32.add
        i32.const 4
        i32.mul
        i32.load
        call $reply
        drop
      else
        local.get $tag
        i32.const 97
        i32.add
        i32.const -1
        call $reply
        drop
      end
      br $serve
    end))`;

// Third-party handoff. Alice (on K1) holds Bob (handle 0, on K2) and Carol (handle 1, on K3), and sends Bob a
// reference to Carol with method 1 (take). Bob asks Carol three times, with method 2 (next), for the next letter and
// prints what he gets.
P.alice = `(module
  (import "cap" "send" (func $send (param i32 i32 i32 i32) (result i32)))
  (import "cap" "wait" (func $wait (param i32) (result i32)))
  (func $start (export "_start")
    i32.const 0
    i32.const 1
    i32.const 0
    i32.const 1
    call $send
    call $wait
    drop))`;

P.bob = `(module
  (import "cap" "make" (func $make (param i32) (result i32)))
  (import "cap" "publish" (func $publish (param i32) (result i32)))
  (import "cap" "recv" (func $recv (param i32) (result i32)))
  (import "cap" "reply" (func $reply (param i32 i32) (result i32)))
  (import "cap" "send" (func $send (param i32 i32 i32 i32) (result i32)))
  (import "cap" "wait" (func $wait (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $carol i32) (local $i i32)
    i32.const 0
    call $make
    call $publish
    drop
    i32.const 64
    call $recv
    drop
    i32.const 76
    i32.load
    local.set $carol
    i32.const 0
    i32.const -1
    call $reply
    drop
    loop $ask
      local.get $carol
      i32.const 2
      i32.const 0
      i32.const -1
      call $send
      call $wait
      call $putc
      local.get $i
      i32.const 1
      i32.add
      local.tee $i
      i32.const 3
      i32.lt_u
      br_if $ask
    end))`;

P.carol = `(module
  (import "cap" "make" (func $make (param i32) (result i32)))
  (import "cap" "publish" (func $publish (param i32) (result i32)))
  (import "cap" "recv" (func $recv (param i32) (result i32)))
  (import "cap" "reply" (func $reply (param i32 i32) (result i32)))
  (memory 1)
  (func $start (export "_start") (local $n i32)
    i32.const 0
    call $make
    call $publish
    drop
    loop $serve
      i32.const 64
      call $recv
      drop
      local.get $n
      i32.const 65
      i32.add
      i32.const -1
      call $reply
      drop
      local.get $n
      i32.const 1
      i32.add
      local.set $n
      br $serve
    end))`;

// Distributed garbage collection. The server answers method 1 (get) on its bootstrap object with one shared object
// (tag 1), and method 2 (read) on the shared object with the byte 'x'. A user gets the shared object, reads it,
// prints the byte and exits, which drops every handle it holds.
P.shared = `(module
  (import "cap" "make" (func $make (param i32) (result i32)))
  (import "cap" "publish" (func $publish (param i32) (result i32)))
  (import "cap" "recv" (func $recv (param i32) (result i32)))
  (import "cap" "reply" (func $reply (param i32 i32) (result i32)))
  (memory 1)
  (func $start (export "_start") (local $shared i32)
    i32.const 0
    call $make
    call $publish
    drop
    i32.const 1
    call $make
    local.set $shared
    loop $serve
      i32.const 64
      call $recv
      drop
      i32.const 64
      i32.load
      if
        i32.const 120
        i32.const -1
        call $reply
        drop
      else
        i32.const 0
        local.get $shared
        call $reply
        drop
      end
      br $serve
    end))`;

P.user = `(module
  (import "cap" "send" (func $send (param i32 i32 i32 i32) (result i32)))
  (import "cap" "wait" (func $wait (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start") (local $h i32)
    i32.const 0
    i32.const 1
    i32.const 0
    i32.const -1
    call $send
    local.tee $h
    call $wait
    drop
    local.get $h
    i32.const 2
    i32.const 0
    i32.const -1
    call $send
    call $wait
    call $putc))`;

// Ordering. `echo` (on K2) answers every message with the capability attached to it. `mark` (on K1) prints the digit
// of the method of every message it receives. `order` (on K1) holds echo (handle 0), mark (handle 1) and Carol on K3
// (handle 2). It gives echo the reference to mark (method 9, give) and sends method 1 to the promise of echo's
// answer at once, method 2 after a call to Carol (method 7, tick) returns, and method 3 after the promise has settled.
P.echo = `(module
  (import "cap" "make" (func $make (param i32) (result i32)))
  (import "cap" "publish" (func $publish (param i32) (result i32)))
  (import "cap" "recv" (func $recv (param i32) (result i32)))
  (import "cap" "reply" (func $reply (param i32 i32) (result i32)))
  (memory 1)
  (func $start (export "_start")
    i32.const 0
    call $make
    call $publish
    drop
    loop $serve
      i32.const 64
      call $recv
      drop
      i32.const 0
      i32.const 76
      i32.load
      call $reply
      drop
      br $serve
    end))`;

P.mark = `(module
  (import "cap" "make" (func $make (param i32) (result i32)))
  (import "cap" "publish" (func $publish (param i32) (result i32)))
  (import "cap" "recv" (func $recv (param i32) (result i32)))
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start")
    i32.const 0
    call $make
    call $publish
    drop
    loop $serve
      i32.const 64
      call $recv
      drop
      i32.const 68
      i32.load
      i32.const 48
      i32.add
      call $putc
      br $serve
    end))`;

P.order = `(module
  (import "cap" "send" (func $send (param i32 i32 i32 i32) (result i32)))
  (import "cap" "wait" (func $wait (param i32) (result i32)))
  (func $start (export "_start") (local $p i32)
    i32.const 0
    i32.const 9
    i32.const 0
    i32.const 1
    call $send
    local.set $p
    local.get $p
    i32.const 1
    i32.const 0
    i32.const -1
    call $send
    drop
    i32.const 2
    i32.const 7
    i32.const 0
    i32.const -1
    call $send
    call $wait
    drop
    local.get $p
    i32.const 2
    i32.const 0
    i32.const -1
    call $send
    drop
    local.get $p
    call $wait
    drop
    local.get $p
    i32.const 3
    i32.const 0
    i32.const -1
    call $send
    drop))`;

module.exports = P;
