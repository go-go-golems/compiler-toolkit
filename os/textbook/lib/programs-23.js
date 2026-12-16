// lib/programs-23.js — Chapter 23's shared workload: write the six bytes "hello\n" to the console, in the form each
// example operating system's interface needs. Chapter 1's hello (lib/programs.js) already runs unchanged on every
// kernel that provides os.putc; these are the others.
const P = {};
const H = require('book:lib/programs').hello;

// OS-1, POSIX personality: one write(1, buffer, 6) system call, which copies six bytes out of the guest.
P.hello1 = `(module
  (import "posix" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "hello\\n")
  (func $start (export "_start")
    i32.const 1
    i32.const 0
    i32.const 6
    call $write
    drop))`;

// OS-5: authority only as handles; handle 0 is a key with the WRITE right to the console's file object.
P.hello5 = `(module
  (import "key" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "hello\\n")
  (func $start (export "_start")
    i32.const 0
    i32.const 0
    i32.const 6
    call $write
    drop))`;

// OS-7: a process in OS-7's own language, which the kernel compiles into one module with every process; putc is a
// statement of the language and every array access is bounds-checked.
P.hello7 = 'process hello { array s[6] = { 104, 101, 108, 108, 111, 10 }; var i = 0; while (i < 6) { putc(s[i]); i = i + 1; } }';

// OS-6: an extension on the message path, admitted only after the verifier proves it safe. It writes the bytes into
// its scratch area (1024…1535) and emits them to the subscriber.
P.hello6 = `(module
  (import "sieve" "emit" (func $emit (param i32 i32)))
  (memory 1)
  (func $run (export "run") (param $len i32) (result i32)
    i32.const 1024
    i32.const 104
    i32.store8
    i32.const 1025
    i32.const 101
    i32.store8
    i32.const 1026
    i32.const 108
    i32.store8
    i32.const 1027
    i32.const 108
    i32.store8
    i32.const 1028
    i32.const 111
    i32.store8
    i32.const 1029
    i32.const 10
    i32.store8
    i32.const 1024
    i32.const 6
    call $emit
    i32.const 1))`;

// OS-8: the console is a service behind the versioned interface console@1; a client imports its putc.
P.CONSOLE8 = { 'console@1': { putc: [['i32'], []] } };
P.console8 = `(module
  (memory 1)
  (global $n (mut i32) (i32.const 0))
  (func $putc (export "putc") (param $c i32)
    global.get $n
    local.get $c
    i32.store8 offset=16
    global.get $n
    i32.const 1
    i32.add
    global.set $n))`;
P.hello8 = H.replace('(import "os" "putc"', '(import "console@1" "putc"');

// OS-12: a serverless function; its entry point is handle, not _start.
P.hello12 = H.replace('(export "_start")', '(export "handle")');

// OS-9: hello that moves itself to the other node after writing "hel" (os.go(1)), and writes the rest there.
P.hello9 = `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "go" (func $go (param i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "hello\\n")
  (func $start (export "_start") (local $p i32) (local $c i32)
    block $done
      loop $next
        local.get $p
        i32.const 3
        i32.eq
        if
          i32.const 1
          call $go
          drop
        end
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
    end))`;

module.exports = P;
