// lib/programs-10.js — the guest programs of Chapter 10 (OS-5 Keys) and the systems that run them: Hardy's
// confused deputy in an ACL world and in a capability world, attenuation, and revocation through a caretaker and
// through a membrane.
const { contract, R } = require('book:lib/os5');
const P = {};

// compile(i32 source-path length, bytes both paths) in the ACL world; compile(handle source, handle output) with keys
P.COMPILE_ACL = contract('compile', { compile: { dir: 'in', fields: ['i32', 'bytes'] }, done: { dir: 'out', fields: ['i32'] } },
  { idle: { compile: 'busy' }, busy: { done: 'idle' } });
P.COMPILE_CAP = contract('compile', { compile: { dir: 'in', fields: ['handle', 'handle'] }, done: { dir: 'out', fields: ['i32'] } },
  { idle: { compile: 'busy' }, busy: { done: 'idle' } });
P.CAROL = contract('carol', { get: { dir: 'in', fields: [] }, file: { dir: 'out', fields: ['handle'] } }, { idle: { get: 'busy' }, busy: { file: 'idle' } });
P.ALICE = contract('alice', { ping: { dir: 'in', fields: [] }, done: { dir: 'out', fields: ['i32'] } }, { idle: { ping: 'busy' }, busy: { done: 'idle' } });

const imports = `  (import "ipc" "recv" (func $recv (param i32 i32 i32) (result i32)))
  (import "ipc" "reply_recv" (func $reply_recv (param i32 i32 i32 i32 i32) (result i32)))`;

// The deputy with ACLs: it opens both files by name, so the kernel checks them against its own identity and its
// caller's. It copies the source to the output (the "compilation") and appends a billing record to /sysx/bill.
P.compilerACL = `(module
${imports}
  (import "key" "open" (func $open (param i32 i32 i32) (result i32)))
  (import "key" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "key" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 3072) "/sysx/bill")
  (data (i32.const 3088) "user 1\\n")
  (func $start (export "_start") (local $n i32) (local $len i32) (local $res i32)
    i32.const 0
    i32.const 0
    i32.const 512
    call $recv
    local.set $n
    loop $serve
      i32.const 8
      i32.const 4
      i32.load
      i32.const ${R.READ}
      call $open
      i32.const 1024
      i32.const 1024
      call $read
      local.set $len
      i32.const 8
      i32.const 4
      i32.load
      i32.add
      local.get $n
      i32.const 8
      i32.sub
      i32.const 4
      i32.load
      i32.sub
      i32.const ${R.WRITE | R.TRUNC}
      call $open
      i32.const 1024
      local.get $len
      call $write
      local.tee $res
      i32.const 0
      i32.ge_s
      if
        i32.const 3072
        i32.const 10
        i32.const ${R.WRITE}
        call $open
        i32.const 3088
        i32.const 7
        call $write
        drop
      end
      i32.const 2048
      i32.const 2
      i32.store
      i32.const 2052
      local.get $res
      i32.store
      i32.const 0
      i32.const 2048
      i32.const 8
      i32.const 0
      i32.const 512
      call $reply_recv
      local.set $n
      br $serve
    end))`;

// The deputy with keys: the request carries two keys, which the kernel has installed in its table; it bills with
// its own key, handle 1.
P.compilerCap = `(module
${imports}
  (import "key" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "key" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 3088) "user 1\\n")
  (func $start (export "_start") (local $len i32) (local $res i32)
    i32.const 0
    i32.const 0
    i32.const 512
    call $recv
    drop
    loop $serve
      i32.const 4
      i32.load
      i32.const 1024
      i32.const 1024
      call $read
      local.set $len
      i32.const 8
      i32.load
      i32.const 1024
      local.get $len
      call $write
      local.tee $res
      i32.const 0
      i32.ge_s
      if
        i32.const 1
        i32.const 3088
        i32.const 7
        call $write
        drop
      end
      i32.const 2048
      i32.const 2
      i32.store
      i32.const 2052
      local.get $res
      i32.store
      i32.const 0
      i32.const 2048
      i32.const 8
      i32.const 0
      i32.const 512
      call $reply_recv
      drop
      br $serve
    end))`;

// Clients: one request; the call's result at 512, the deputy's done value at 516.
const call = (len) => `    i32.const 512
    i32.const 0
    i32.const 0
    i32.const ${len}
    i32.const 1024
    i32.const 64
    call $call
    i32.store
    i32.const 516
    i32.const 1028
    i32.load
    i32.store`;
P.clientACL = (out) => { const src = '/home/user/prog.f'; return `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00\\${src.length.toString(16).padStart(2, '0')}\\00\\00\\00${src}${out}")
  (func $start (export "_start")
${call(8 + src.length + out.length)}))`; };
P.clientCap = (outKey) => `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00\\01\\00\\00\\00\\${outKey.toString(16).padStart(2, '0')}\\00\\00\\00")
  (func $start (export "_start")
${call(12)}))`;
// The user opening the bill directly in the ACL world: the result at 512.
P.direct = `(module
  (import "key" "open" (func $open (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "/sysx/bill")
  (func $start (export "_start")
    i32.const 512
    i32.const 0
    i32.const 10
    i32.const ${R.WRITE}
    call $open
    i32.store))`;

// The confused deputy, in either world: world 'acl' or 'cap'; out: a path (ACL) or a key index (capabilities).
P.FILES = { '/home/user/prog.f': 'PROGRAM HELLO\n', '/home/user/prog.o': '', '/sysx/bill': 'ada 3\nbob 5\n' };
P.ACLS = { '/home/user/prog.f': { user: 'rw' }, '/home/user/prog.o': { user: 'rw' }, '/sysx/bill': { compiler: 'rw', user: 'r' } };
P.bootDeputy = (world, out, { trace = false } = {}) => {
  const { Keys } = require('book:lib/os5');
  const k = new Keys({ trace }), f = {};
  for (const [name, text] of Object.entries(P.FILES)) f[name] = k.file(name, text, P.ACLS[name]);
  const ep = k.object(k.endpoint('compile', world === 'acl' ? P.COMPILE_ACL : P.COMPILE_CAP));
  if (world === 'acl') {
    k.spawn('compiler', P.compilerACL, { keys: [k.key(ep, R.SERVE)], ambient: true, principal: 'compiler' });
    k.spawn('user', P.clientACL(out), { keys: [k.key(ep, R.SEND)], principal: 'user' });
  } else {
    k.spawn('compiler', P.compilerCap, { keys: [k.key(ep, R.SERVE), k.key(f['/sysx/bill'], R.WRITE)], principal: 'compiler' });
    k.spawn('user', P.clientCap(out), { principal: 'user', keys: [k.key(ep, R.SEND), k.key(f['/home/user/prog.f'], R.READ | R.XFER),
      k.key(f['/home/user/prog.o'], R.WRITE | R.XFER), k.key(f['/sysx/bill'], R.READ | R.XFER)] });
  }
  return k;
};
P.bootDirect = () => {
  const { Keys } = require('book:lib/os5'); const k = new Keys();
  for (const [name, text] of Object.entries(P.FILES)) k.file(name, text, P.ACLS[name]);
  k.spawn('user', P.direct, { ambient: true, principal: 'user' }); return k;
};

// Attenuation: from a read-write key with DUP, derive a read-and-dup key, then try to get WRITE back.
// Results at 512…: the two dup results, then write through the original, the first copy and the second copy.
P.attenuate = `(module
  (import "key" "dup" (func $dup (param i32 i32) (result i32)))
  (import "key" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "x")
  (func $start (export "_start") (local $a i32) (local $b i32)
    i32.const 0
    i32.const ${R.READ | R.DUP}
    call $dup
    local.set $a
    local.get $a
    i32.const ${R.ALL}
    call $dup
    local.set $b
    i32.const 512
    local.get $a
    i32.store
    i32.const 516
    local.get $b
    i32.store
    i32.const 520
    i32.const 0
    i32.const 0
    i32.const 1
    call $write
    i32.store
    i32.const 524
    local.get $a
    i32.const 0
    i32.const 1
    call $write
    i32.store
    i32.const 528
    local.get $b
    i32.const 0
    i32.const 1
    call $write
    i32.store))`;
P.bootAttenuate = () => { const { Keys } = require('book:lib/os5'); const k = new Keys(); const f = k.file('/tmp/log', ''); k.spawn('p', P.attenuate, { keys: [k.key(f, R.READ | R.WRITE | R.DUP)] }); return k; };

// Revocation. Alice serves "ping": she shuts her gate (handle 1) and answers. Bob reads 4 bytes through handle 0,
// pings Alice (handle 1), and reads 4 more: results at 512 and 516.
P.alice = `(module
${imports}
  (import "key" "revoke" (func $revoke (param i32) (result i32)))
  (memory 1)
  (func $start (export "_start")
    i32.const 0
    i32.const 0
    i32.const 64
    call $recv
    drop
    loop $serve
      i32.const 1
      call $revoke
      drop
      i32.const 128
      i32.const 2
      i32.store
      i32.const 0
      i32.const 128
      i32.const 8
      i32.const 0
      i32.const 64
      call $reply_recv
      drop
      br $serve
    end))`;
const ping = `    i32.const 1
    i32.const 256
    i32.const 4
    i32.const 300
    i32.const 64
    call $call
    drop`;
P.bob = `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (import "key" "read" (func $read (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 256) "\\01\\00\\00\\00")
  (func $start (export "_start")
    i32.const 512
    i32.const 0
    i32.const 1024
    i32.const 4
    call $read
    i32.store
${ping}
    i32.const 516
    i32.const 0
    i32.const 1088
    i32.const 4
    call $read
    i32.store))`;
// Carol serves "get" with a key to her own file (her handle 1) in the reply.
P.carol = `(module
${imports}
  (memory 1)
  (data (i32.const 128) "\\02\\00\\00\\00\\01\\00\\00\\00")
  (func $start (export "_start")
    i32.const 0
    i32.const 0
    i32.const 64
    call $recv
    drop
    loop $serve
      i32.const 0
      i32.const 128
      i32.const 8
      i32.const 0
      i32.const 64
      call $reply_recv
      drop
      br $serve
    end))`;
// Bob, given Carol's endpoint through Alice's gate: get a key to Carol's file, read it, ping Alice, read it again,
// then ask Carol again. Results at 512 (read), 516 (read after the revocation) and 520 (the second get).
P.bob2 = `(module
  (import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))
  (import "key" "read" (func $read (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "\\01\\00\\00\\00")
  (data (i32.const 256) "\\01\\00\\00\\00")
  (func $start (export "_start") (local $f i32)
    i32.const 0
    i32.const 0
    i32.const 4
    i32.const 1024
    i32.const 64
    call $call
    drop
    i32.const 1028
    i32.load
    local.set $f
    i32.const 512
    local.get $f
    i32.const 2048
    i32.const 4
    call $read
    i32.store
${ping}
    i32.const 516
    local.get $f
    i32.const 2112
    i32.const 4
    call $read
    i32.store
    i32.const 520
    i32.const 0
    i32.const 0
    i32.const 4
    i32.const 1024
    i32.const 64
    call $call
    i32.store))`;
// gate: 'caretaker' or 'membrane'; with bob: Bob reads a file through the gate; with carol: Bob reaches Carol through it
P.bootRevoke = (gateKind = 'caretaker', who = 'carol', { trace = false, probe = null } = {}) => {
  const { Keys } = require('book:lib/os5');
  const k = new Keys({ trace, probe });
  const g = gateKind === 'membrane' ? k.membrane('M') : k.caretaker('G');
  const alice = k.object(k.endpoint('alice', P.ALICE));
  k.spawn('alice', P.alice, { keys: [k.key(alice, R.SERVE), k.key(g, 0)] });
  if (who === 'bob') {
    const f = k.file('/home/carol/notes', 'carol notes\n');
    k.spawn('bob', P.bob, { keys: [k.key(f, R.READ, [g]), k.key(alice, R.SEND)] });
  } else {
    const f = k.file('/home/carol/secret', 'carol secret\n'), carol = k.object(k.endpoint('carol', P.CAROL));
    k.spawn('carol', P.carol, { keys: [k.key(carol, R.SERVE), k.key(f, R.READ | R.XFER)] });
    k.spawn('bob', P.bob2, { keys: [k.key(carol, R.SEND, [g]), k.key(alice, R.SEND)] });
  }
  return k;
};
P.results = (k, name, n) => { const p = k.procs.find((q) => q.name === name), dv = new DataView(p.m.memory.buffer); return Array.from({ length: n }, (_, i) => dv.getInt32(512 + 4 * i, true)); };
module.exports = P;
