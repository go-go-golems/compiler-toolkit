// lib/programs-03.js — the guest programs of Chapter 3, in WAT. cat() builds the one program the chapter runs under
// both personalities of OS-1; the others are each refused by one phase of the loader.
const P = {};

// cat: open one file, copy it to the console `size` bytes at a time through a buffer at `buf`, close it.
// api 'posix' opens an absolute path; api 'fs' opens a path relative to handle 0, the preopened directory.
P.cat = ({ api = 'posix', path = api === 'posix' ? '/home/ada/notes.txt' : 'notes.txt', name = 'cat', buf = 1024, size = 64 } = {}) => {
  const posix = api === 'posix', open = posix ? '$open' : '$open_at';
  return `(module
  (import "${posix ? 'posix' : 'fs'}" "${posix ? 'open' : 'open_at'}" (func ${open} (param i32 i32${posix ? '' : ' i32'}) (result i32)))
  (import "${posix ? 'posix' : 'fs'}" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "${posix ? 'posix' : 'fs'}" "write" (func $write (param i32 i32 i32) (result i32)))
  (import "${posix ? 'posix' : 'fs'}" "close" (func $close (param i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "${path}")
  (data (i32.const 64) "${name}: cannot open\\n")
  (func $start (export "_start") (local $fd i32) (local $n i32)
${posix ? '' : '    i32.const 0\n'}    i32.const 0
    i32.const ${path.length}
    call ${open}
    local.tee $fd
    i32.const 0
    i32.lt_s
    if
      i32.const ${posix ? 2 : 1}
      i32.const 64
      i32.const ${name.length + 14}
      call $write
      drop
      return
    end
    block $done
      loop $next
        local.get $fd
        i32.const ${buf}
        i32.const ${size}
        call $read
        local.tee $n
        i32.const 0
        i32.le_s
        br_if $done
        i32.const 1
        i32.const ${buf}
        local.get $n
        call $write
        drop
        br $next
      end
    end
    local.get $fd
    call $close
    drop))`;
};

// Refused at link time: OS-1 has no system call named socket.
P.socket = `(module
  (import "posix" "socket" (func $socket (param i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (func $start (export "_start")
    i32.const 2
    i32.const 1
    i32.const 0
    call $socket
    drop))`;

// Refused at link time: posix.read exists, but takes three arguments, not one.
P.wrongtype = `(module
  (import "posix" "read" (func $read (param i32) (result i32)))
  (memory (export "memory") 1)
  (func $start (export "_start")
    i32.const 0
    call $read
    drop))`;

// Refused at link time: the kernel cannot reach a memory the program does not export.
P.nomemory = `(module
  (import "posix" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "hi\\n")
  (func $start (export "_start")
    i32.const 1
    i32.const 0
    i32.const 3
    call $write
    drop))`;

// Refused when memory is allocated: 300 pages is more than OS-1 gives a process.
P.huge = `(module
  (memory (export "memory") 300)
  (func $start (export "_start")))`;

// Refused when memory is allocated: the data segment ends past the last byte of the one page.
P.spill = `(module
  (memory (export "memory") 1)
  (data (i32.const 65530) "0123456789")
  (func $start (export "_start")))`;

// Refused when the start function runs: it traps before _start can be called.
P.startup = `(module
  (memory (export "memory") 1)
  (func $init
    unreachable)
  (start $init)
  (func $start (export "_start")))`;

// Reads handle (or descriptor) 2 without opening anything: the number selects nothing in its own table.
P.guess = `(module
  (import "fs" "read" (func $read (param i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (func $start (export "_start")
    i32.const 2
    i32.const 1024
    i32.const 64
    call $read
    drop))`;

// The refused programs of Figure 3.1, in phase order. `cut` keeps only the first bytes of the assembled module.
P.refused = [
  { name: 'truncated', src: P.cat(), cut: 34 },
  { name: 'underflow', src: '(module\n  (func $f (export "f") (result i32)\n    i32.const 1\n    i32.add))' },
  { name: 'socket', src: P.socket },
  { name: 'wrongtype', src: P.wrongtype },
  { name: 'nomemory', src: P.nomemory },
  { name: 'huge', src: P.huge },
  { name: 'spill', src: P.spill },
  { name: 'startup', src: P.startup },
];
// The run of OS-1 in §3.8, in the order the kernel runs them; pid k is entry k − 1.
P.session = () => [
  { name: 'cat', src: P.cat(), personality: 'posix' },
  { name: 'snoop', src: P.cat({ path: '/home/bob/diary.txt', name: 'snoop' }), personality: 'posix' },
  { name: 'cat', src: P.cat({ api: 'fs' }), personality: 'handles' },
  { name: 'snoop', src: P.cat({ api: 'fs', path: '../bob/diary.txt', name: 'snoop' }), personality: 'handles' },
  { name: 'cat', src: P.cat({ api: 'fs', path: 'diary.txt' }), personality: 'handles', home: '/home/bob' },
  { name: 'guess', src: P.guess, personality: 'handles' },
  { name: 'badptr', src: P.cat({ name: 'badptr', buf: 65500 }), personality: 'posix' },
  ...P.refused.map((r) => ({ ...r, personality: 'posix' })),
  { name: 'wrongapi', src: P.cat(), personality: 'handles' },
];
// Assemble an entry of P.refused or P.session to bytes, with the book's assembler passed in.
P.bytes = (wat, e) => { const b = wat(e.src); return e.cut ? b.slice(0, e.cut) : b; };

module.exports = P;
