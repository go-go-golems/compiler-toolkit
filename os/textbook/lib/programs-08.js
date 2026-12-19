// lib/programs-08.js — the guest programs of Chapter 8 (OS-4 Postbox), in WAT, and the channel contracts they use.
// Servers: the console driver (synchronous, asynchronous and shared-ring versions) and a file server.
// Clients: hello4, cat4, rogue, and generated "lines" clients that write n lines of len bytes in each style.
const { contract } = require('book:lib/os4');
const P = {};

// The contracts. write = tag 1, done = tag 2 on the console; get = 1, data = 2, error = 3 on the file server.
P.CONSOLE = contract('console',
  { write: { dir: 'in', fields: ['bytes'] }, done: { dir: 'out', fields: ['i32'] } },
  { idle: { write: 'busy' }, busy: { done: 'idle' } });
P.FILES = contract('files',
  { get: { dir: 'in', fields: ['bytes'] }, data: { dir: 'out', fields: ['bytes'] }, error: { dir: 'out', fields: ['i32'] } },
  { idle: { get: 'busy' }, busy: { data: 'idle', error: 'idle' } });
P.LOG = contract('log', { write: { dir: 'in', fields: ['bytes'] } }, { open: { write: 'open' } });

// The console driver as a server: receive write(bytes), put each byte on the device, reply done(count).
P.consoleServer = `(module
  (import "ipc" "recv" (func $recv (param i32 i32 i32) (result i32)))
  (import "ipc" "reply_recv" (func $reply_recv (param i32 i32 i32 i32 i32) (result i32)))
  (import "dev" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $n i32) (local $i i32)
    i32.const 0
    i32.const 0
    i32.const 512
    call $recv
    local.set $n
    loop $serve
      i32.const 4
      local.set $i
      block $written
        loop $byte
          local.get $i
          local.get $n
          i32.ge_s
          br_if $written
          local.get $i
          i32.load8_u
          call $putc
          local.get $i
          i32.const 1
          i32.add
          local.set $i
          br $byte
        end
      end
      i32.const 1024
      i32.const 2
      i32.store
      i32.const 1028
      local.get $n
      i32.const 4
      i32.sub
      i32.store
      i32.const 0
      i32.const 1024
      i32.const 8
      i32.const 0
      i32.const 512
      call $reply_recv
      local.set $n
      br $serve
    end))`;

// The same server with reply and recv as two separate kernel calls: one more crossing per request.
P.consoleServer3 = P.consoleServer
  .replace('(import "ipc" "reply_recv" (func $reply_recv (param i32 i32 i32 i32 i32) (result i32)))',
    '(import "ipc" "reply" (func $reply (param i32 i32) (result i32)))')
  .replace(`      i32.const 0
      i32.const 1024
      i32.const 8
      i32.const 0
      i32.const 512
      call $reply_recv`, `      i32.const 1024
      i32.const 8
      call $reply
      drop
      i32.const 0
      i32.const 0
      i32.const 512
      call $recv`);

// The asynchronous console: receive queued write messages; there is no reply.
P.logServer = `(module
  (import "ipc" "recv" (func $recv (param i32 i32 i32) (result i32)))
  (import "dev" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start") (local $n i32) (local $i i32)
    loop $serve
      i32.const 0
      i32.const 0
      i32.const 512
      call $recv
      local.set $n
      i32.const 4
      local.set $i
      block $written
        loop $byte
          local.get $i
          local.get $n
          i32.ge_s
          br_if $written
          local.get $i
          i32.load8_u
          call $putc
          local.get $i
          i32.const 1
          i32.add
          local.set $i
          br $byte
        end
      end
      br $serve
    end))`;

// The console as the consumer of a ring in a shared page: +0 head (the consumer's), +4 tail (the producer's),
// +8 "consumer asleep", +12 "producer asleep", then 256 data bytes from +16. Handle 0 is the "data" notification,
// handle 1 the "space" notification. Each side notifies only when the other has said it is asleep.
P.ringConsole = `(module
  (import "ipc" "map" (func $map (result i32)))
  (import "ipc" "notify" (func $notify (param i32) (result i32)))
  (import "ipc" "wait" (func $wait (param i32) (result i32)))
  (import "dev" "putc" (func $putc (param i32)))
  (memory 2)
  (func $start (export "_start") (local $ring i32) (local $head i32) (local $tail i32)
    call $map
    local.set $ring
    loop $serve
      local.get $ring
      i32.load offset=4
      local.set $tail
      block $empty
        loop $drain
          local.get $head
          local.get $tail
          i32.eq
          br_if $empty
          local.get $ring
          local.get $head
          i32.const 255
          i32.and
          i32.add
          i32.load8_u offset=16
          call $putc
          local.get $head
          i32.const 1
          i32.add
          local.set $head
          br $drain
        end
      end
      local.get $ring
      local.get $head
      i32.store
      local.get $ring
      i32.load offset=12
      if
        local.get $ring
        i32.const 0
        i32.store offset=12
        i32.const 1
        call $notify
        drop
      end
      local.get $ring
      i32.const 1
      i32.store offset=8
      local.get $ring
      i32.load offset=4
      local.get $head
      i32.eq
      if
        i32.const 0
        call $wait
        drop
      end
      local.get $ring
      i32.const 0
      i32.store offset=8
      br $serve
    end))`;

// A directory in the file server's data segment: [name length][name][data length][data] … then a 0 byte.
const hex = (n) => '\\' + n.toString(16).padStart(2, '0');
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
P.FILEDATA = { motd: 'Welcome to OS-4.\n', notes: "IPC is the kernel's only service.\n" };
const dir = Object.entries(P.FILEDATA).map(([n, d]) => hex(n.length) + esc(n) + hex(d.length) + esc(d)).join('') + '\\00';

// The file server: get(name) → data(bytes) or error(−2, ENOENT).
P.fileServer = `(module
  (import "ipc" "recv" (func $recv (param i32 i32 i32) (result i32)))
  (import "ipc" "reply_recv" (func $reply_recv (param i32 i32 i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 2048) "${dir}")
  (func $eq (param $a i32) (param $b i32) (param $n i32) (result i32)
    block $differ
      loop $next
        local.get $n
        i32.eqz
        if
          i32.const 1
          return
        end
        local.get $a
        i32.load8_u
        local.get $b
        i32.load8_u
        i32.ne
        br_if $differ
        local.get $a
        i32.const 1
        i32.add
        local.set $a
        local.get $b
        i32.const 1
        i32.add
        local.set $b
        local.get $n
        i32.const 1
        i32.sub
        local.set $n
        br $next
      end
    end
    i32.const 0)
  (func $find (param $len i32) (result i32) (local $p i32) (local $nl i32)
    i32.const 2048
    local.set $p
    block $none
      loop $entry
        local.get $p
        i32.load8_u
        local.tee $nl
        i32.eqz
        br_if $none
        local.get $nl
        local.get $len
        i32.eq
        if
          local.get $p
          i32.const 1
          i32.add
          i32.const 4
          local.get $len
          call $eq
          if
            local.get $p
            return
          end
        end
        local.get $p
        local.get $nl
        i32.add
        i32.const 1
        i32.add
        local.tee $p
        i32.load8_u
        local.get $p
        i32.add
        i32.const 1
        i32.add
        local.set $p
        br $entry
      end
    end
    i32.const 0)
  (func $start (export "_start") (local $n i32) (local $e i32) (local $dl i32) (local $i i32) (local $r i32)
    i32.const 0
    i32.const 0
    i32.const 512
    call $recv
    local.set $n
    loop $serve
      local.get $n
      i32.const 4
      i32.sub
      call $find
      local.tee $e
      i32.eqz
      if
        i32.const 1024
        i32.const 3
        i32.store
        i32.const 1028
        i32.const -2
        i32.store
        i32.const 8
        local.set $r
      else
        local.get $e
        local.get $e
        i32.load8_u
        i32.add
        i32.const 1
        i32.add
        local.tee $e
        i32.load8_u
        local.set $dl
        i32.const 1024
        i32.const 2
        i32.store
        i32.const 0
        local.set $i
        block $copied
          loop $copy
            local.get $i
            local.get $dl
            i32.ge_u
            br_if $copied
            i32.const 1028
            local.get $i
            i32.add
            local.get $e
            i32.const 1
            i32.add
            local.get $i
            i32.add
            i32.load8_u
            i32.store8
            local.get $i
            i32.const 1
            i32.add
            local.set $i
            br $copy
          end
        end
        local.get $dl
        i32.const 4
        i32.add
        local.set $r
      end
      i32.const 0
      i32.const 1024
      local.get $r
      i32.const 0
      i32.const 512
      call $reply_recv
      local.set $n
      br $serve
    end))`;

// hello, written through the console server: one write message of 10 bytes, tag 1 then "hello\n".
P.hello4 = `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00hello\\n")
  (func $start (export "_start")
    i32.const 0
    i32.const 0
    i32.const 10
    i32.const 64
    i32.const 64
    call $call
    drop))`;

// cat: ask the file server (handle 1) for a file, then send its bytes to the console (handle 0). The reply
// arrives at 1024 as data(bytes); overwriting its tag with 1 turns it into write(bytes) without copying it.
P.cat4 = (name = 'motd') => `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00${name}")
  (func $start (export "_start") (local $n i32)
    i32.const 1
    i32.const 0
    i32.const ${4 + name.length}
    i32.const 1024
    i32.const 512
    call $call
    local.set $n
    i32.const 1024
    i32.load
    i32.const 2
    i32.ne
    if
      return
    end
    i32.const 1024
    i32.const 1
    i32.store
    i32.const 0
    i32.const 1024
    local.get $n
    i32.const 2048
    i32.const 64
    call $call
    drop))`;

// rogue: four messages that break the console's contract or the ABI, each result stored at 512, 516, 520, 524;
// then one correct write.
P.rogue = `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\02\\00\\00\\00\\05\\00\\00\\00")
  (data (i32.const 16) "\\09\\00\\00\\00junk")
  (data (i32.const 32) "\\01\\00\\00\\00ok\\n")
  (func $start (export "_start")
    i32.const 512
    i32.const 0
    i32.const 0
    i32.const 8
    i32.const 256
    i32.const 64
    call $call
    i32.store
    i32.const 516
    i32.const 0
    i32.const 16
    i32.const 8
    i32.const 256
    i32.const 64
    call $call
    i32.store
    i32.const 520
    i32.const 0
    i32.const 65530
    i32.const 16
    i32.const 256
    i32.const 64
    call $call
    i32.store
    i32.const 524
    i32.const 0
    i32.const 32
    i32.const 2
    i32.const 256
    i32.const 64
    call $call
    i32.store
    i32.const 0
    i32.const 32
    i32.const 7
    i32.const 256
    i32.const 64
    call $call
    drop))`;

// A client that drives the console directly: the kernel gives dev.putc to drivers only, so this fails to link.
P.direct = `(module
  (import "dev" "putc" (func $putc (param i32)))
  (func $start (export "_start")
    i32.const 104
    call $putc))`;

// Clients that write n lines of len bytes ("abc…\n"), building each line where it will be sent from.
//   call: one synchronous write per line, waiting for done; post: one queued write per line; ring: the bytes
//   go straight into the shared ring (waiting for room for a whole line first); a notification only if the console sleeps.
P.lines = ({ mode = 'call', n = 4, len = 16 } = {}) => {
  if (mode === 'ring') {
    if (len > 256) throw new Error('a line must fit in the 256-byte ring');
    return `(module
  (import "ipc" "map" (func $map (result i32)))
  (import "ipc" "notify" (func $notify (param i32) (result i32)))
  (import "ipc" "wait" (func $wait (param i32) (result i32)))
  (memory 2)
  (global $ring (mut i32) (i32.const 0))
  (global $tail (mut i32) (i32.const 0))
  (func $room (result i32)
    global.get $tail
    global.get $ring
    i32.load
    i32.sub
    i32.const ${256 - len}
    i32.le_u)
  (func $start (export "_start") (local $i i32) (local $j i32)
    call $map
    global.set $ring
    loop $line
      call $room
      i32.eqz
      if
        global.get $ring
        i32.const 1
        i32.store offset=12
        call $room
        i32.eqz
        if
          i32.const 1
          call $wait
          drop
        end
        global.get $ring
        i32.const 0
        i32.store offset=12
      end
      i32.const 0
      local.set $j
      loop $byte
        global.get $ring
        global.get $tail
        local.get $j
        i32.add
        i32.const 255
        i32.and
        i32.add
        local.get $j
        i32.const 26
        i32.rem_u
        i32.const 97
        i32.add
        i32.store8 offset=16
        local.get $j
        i32.const 1
        i32.add
        local.tee $j
        i32.const ${len - 1}
        i32.lt_u
        br_if $byte
      end
      global.get $ring
      global.get $tail
      i32.const ${len - 1}
      i32.add
      i32.const 255
      i32.and
      i32.add
      i32.const 10
      i32.store8 offset=16
      global.get $tail
      i32.const ${len}
      i32.add
      global.set $tail
      global.get $ring
      global.get $tail
      i32.store offset=4
      global.get $ring
      i32.load offset=8
      if
        global.get $ring
        i32.const 0
        i32.store offset=8
        i32.const 0
        call $notify
        drop
      end
      local.get $i
      i32.const 1
      i32.add
      local.tee $i
      i32.const ${n}
      i32.lt_u
      br_if $line
    end))`;
  }
  const send = mode === 'call'
    ? `      i32.const 0
      i32.const 0
      i32.const ${4 + len}
      i32.const 1024
      i32.const 64
      call $call
      drop`
    : `      i32.const 0
      i32.const 0
      i32.const ${4 + len}
      call $post
      drop`;
  return `(module
  ${mode === 'call' ? '(import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))' : '(import "ipc" "post" (func $post (param i32 i32 i32) (result i32)))'}
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00")
  (func $start (export "_start") (local $i i32) (local $j i32)
    loop $line
      i32.const 0
      local.set $j
      loop $byte
        local.get $j
        i32.const 4
        i32.add
        local.get $j
        i32.const 26
        i32.rem_u
        i32.const 97
        i32.add
        i32.store8
        local.get $j
        i32.const 1
        i32.add
        local.tee $j
        i32.const ${len - 1}
        i32.lt_u
        br_if $byte
      end
      i32.const ${4 + len - 1}
      i32.const 10
      i32.store8
${send}
      local.get $i
      i32.const 1
      i32.add
      local.tee $i
      i32.const ${n}
      i32.lt_u
      br_if $line
    end))`;
};

module.exports = P;

// The systems the chapter runs, each a fresh kernel with its servers and one client.
//   boot('hello' | 'cat' | 'rogue' | 'lines', { mode, n, len, queue, combined, trace })
P.boot = (what, { mode = 'call', n = 4, len = 16, queue = 8, combined = true, trace = false, probe = null, file = 'motd' } = {}) => {
  const { Postbox } = require('book:lib/os4');
  const k = new Postbox({ trace, probe });
  if (what === 'lines' && mode === 'ring') {
    k.endpoint('data', null); k.endpoint('space', null);
    k.spawn('console', P.ringConsole, { handles: [['data', 'serve'], 'space'], devices: ['console'] });
    k.spawn('client', P.lines({ mode, n, len }), { handles: ['data', 'space'] });
    k.share('client', 'console');
    return k;
  }
  if (what === 'lines' && mode === 'post') {
    k.endpoint('console', P.LOG, { queue });
    k.spawn('console', P.logServer, { handles: [['console', 'serve']], devices: ['console'] });
    k.spawn('client', P.lines({ mode, n, len }), { handles: ['console'] });
    return k;
  }
  k.endpoint('console', P.CONSOLE);
  k.spawn('console', combined ? P.consoleServer : P.consoleServer3, { handles: [['console', 'serve']], devices: ['console'] });
  if (what === 'cat') { k.endpoint('files', P.FILES); k.spawn('files', P.fileServer, { handles: [['files', 'serve']] }); }
  const client = { hello: P.hello4, cat: P.cat4(file), rogue: P.rogue, lines: P.lines({ mode, n, len }) }[what];
  k.spawn('client', client, { handles: what === 'cat' ? ['console', 'files'] : ['console'] });
  return k;
};

// Two servers that each call the other before receiving: both wait for a reply that never comes.
P.caller = `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (import "ipc" "recv" (func $recv (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00")
  (func $start (export "_start")
    i32.const 1
    i32.const 0
    i32.const 4
    i32.const 64
    i32.const 64
    call $call
    drop
    i32.const 0
    i32.const 128
    i32.const 64
    call $recv
    drop))`;
P.bootDeadlock = () => {
  const { Postbox } = require('book:lib/os4');
  const k = new Postbox({ trace: true });
  k.endpoint('a', null); k.endpoint('b', null);
  k.spawn('A', P.caller, { handles: [['a', 'serve'], 'b'] });
  k.spawn('B', P.caller, { handles: [['b', 'serve'], 'a'] });
  return k;
};
