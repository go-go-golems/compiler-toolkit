// lib/programs-09.js — the guest programs of Chapter 9 and the systems that run them: cat9 (open a path, copy it
// to /dev/cons), and two programs that read k slow streams, one readiness-style (poll, then read) and one
// completion-style (submission and completion rings, enter).
const P = {};

// cat9: open the path at address 0 (its length is the first argument's constant), open /dev/cons, copy 64 bytes
// at a time until read returns 0 or an error. Result codes at 512 (fd of the file) and 516 (last read).
P.cat9 = (path) => `(module
  (import "fs" "open" (func $open (param i32 i32) (result i32)))
  (import "fs" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "fs" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "${path}")
  (data (i32.const 256) "/dev/cons")
  (func $start (export "_start") (local $in i32) (local $out i32) (local $n i32)
    i32.const 512
    i32.const 0
    i32.const ${path.length}
    call $open
    local.tee $in
    i32.store
    local.get $in
    i32.const 0
    i32.lt_s
    if
      return
    end
    i32.const 256
    i32.const 9
    call $open
    local.set $out
    loop $copy
      local.get $in
      i32.const 1024
      i32.const 64
      call $read
      local.tee $n
      i32.const 0
      i32.gt_s
      if
        local.get $out
        i32.const 1024
        local.get $n
        call $write
        drop
        br $copy
      end
    end
    i32.const 516
    local.get $n
    i32.store))`;

// readiness: until k streams are drained, poll for readable streams (their fds land at 512…), then read each one
// into 1024 + 64·(fd − 3). Each stream's data fits in one read. Bytes read in all are stored at 960.
P.pollread = (k) => `(module
  (import "fs" "poll" (func $poll (param i32 i32) (result i32)))
  (import "fs" "read" (func $read (param i32 i32 i32) (result i32)))
  (memory 1)
  (func $start (export "_start") (local $left i32) (local $n i32) (local $i i32) (local $fd i32) (local $r i32)
    i32.const ${k}
    local.set $left
    block $done
      loop $wait
        local.get $left
        i32.eqz
        br_if $done
        i32.const 512
        i32.const ${k}
        call $poll
        local.set $n
        i32.const 0
        local.set $i
        block $next
          loop $each
            local.get $i
            local.get $n
            i32.ge_u
            br_if $next
            i32.const 512
            local.get $i
            i32.const 4
            i32.mul
            i32.add
            i32.load
            local.tee $fd
            local.get $fd
            i32.const 3
            i32.sub
            i32.const 64
            i32.mul
            i32.const 1024
            i32.add
            i32.const 64
            call $read
            local.tee $r
            i32.const 0
            i32.gt_s
            if
              i32.const 960
              i32.const 960
              i32.load
              local.get $r
              i32.add
              i32.store
              local.get $left
              i32.const 1
              i32.sub
              local.set $left
            end
            local.get $i
            i32.const 1
            i32.add
            local.set $i
            br $each
          end
        end
        br $wait
      end
    end))`;

// completion: write k read requests into the submission ring at 256, submit them all with one enter, then take
// completions from the ring at 768 as they come, calling enter again only when the ring is empty.
P.uring = (k) => `(module
  (import "fs" "setup" (func $setup (param i32 i32) (result i32)))
  (import "fs" "enter" (func $enter (param i32 i32) (result i32)))
  (memory 1)
  (func $start (export "_start") (local $i i32) (local $e i32) (local $head i32) (local $done i32)
    i32.const 256
    i32.const 768
    call $setup
    drop
    loop $fill
      i32.const 272
      local.get $i
      i32.const 16
      i32.mul
      i32.add
      local.tee $e
      i32.const 1
      i32.store
      local.get $e
      local.get $i
      i32.const 3
      i32.add
      i32.store offset=4
      local.get $e
      local.get $i
      i32.const 64
      i32.mul
      i32.const 1024
      i32.add
      i32.store offset=8
      local.get $e
      i32.const 64
      i32.store offset=12
      local.get $i
      i32.const 1
      i32.add
      local.tee $i
      i32.const ${k}
      i32.lt_u
      br_if $fill
    end
    i32.const 260
    i32.const ${k}
    i32.store
    i32.const ${k}
    i32.const 1
    call $enter
    drop
    block $done
      loop $reap
        block $empty
          loop $take
            local.get $head
            i32.const 772
            i32.load
            i32.eq
            br_if $empty
            i32.const 960
            i32.const 960
            i32.load
            i32.const 788
            local.get $head
            i32.const 15
            i32.and
            i32.const 8
            i32.mul
            i32.add
            i32.load
            i32.add
            i32.store
            local.get $head
            i32.const 1
            i32.add
            local.set $head
            local.get $done
            i32.const 1
            i32.add
            local.set $done
            br $take
          end
        end
        i32.const 768
        local.get $head
        i32.store
        local.get $done
        i32.const ${k}
        i32.ge_u
        br_if $done
        i32.const 0
        i32.const 1
        call $enter
        drop
        br $reap
      end
    end))`;

// k streams: stream i delivers its bytes at tick at(i); 'spread' (one per tick), 'burst' (all at tick 1), or 'pairs'
P.streams = (k, pattern = 'spread') => Array.from({ length: k }, (_, i) => ({
  at: pattern === 'burst' ? 1 : pattern === 'pairs' ? 1 + Math.floor(i / 2) : 1 + i,
  data: `stream ${i}: ${'.'.repeat(4 + (i % 5))}\n` }));

// A system with one reader: style 'poll' or 'uring', k streams in a pattern.
P.bootIO = (style, k, pattern = 'spread', { trace = false, probe = null } = {}) => {
  const { Postbox } = require('book:lib/os4'), { Files } = require('book:lib/fs9');
  const kk = new Postbox({ trace, probe }); Files.attach(kk);
  kk.spawn('reader', style === 'poll' ? P.pollread(k) : P.uring(k), { streams: P.streams(k, pattern) });
  return kk;
};

// The chapter's file tree and name spaces.
P.TREE = {
  bin: { cat: 'the system cat\n', ls: 'the system ls\n' },
  home: {
    ada: { 'notes.txt': 'Ada: bind is a system call.\n', bin: { cat: "Ada's cat\n" }, lib: { motd: 'hello from ada\n' } },
    bob: { 'notes.txt': 'Bob: unions search in order.\n', 'diary.txt': 'Dear diary\n' },
  },
  dev: {}, usr: {}, tmp: {},
};
// How each name space is built: operations applied in order to a fresh name space. 'grant' binds a directory taken
// from the base name space, as a parent does when it builds a child's name space before starting it.
P.RECIPES = {
  base: [['mount', 'cons', '/dev', 'after']],
  ada: [['mount', 'cons', '/dev', 'after'], ['bind', '/home/ada', '/usr', 'replace'], ['bind', '/home/ada/bin', '/bin', 'before']],
  bob: [['mount', 'cons', '/dev', 'after'], ['bind', '/home/bob', '/usr', 'replace']],
  guest: [['root', 'guestroot'], ['mount', 'cons', '/dev', 'after'], ['mount', 'ramfs', '/tmp', 'replace'], ['grant', '/home/ada/lib', '/usr', 'replace']],
};
P.names = (upto = Infinity) => {
  const { MemFS, DevFS, Namespace } = require('book:lib/fs9');
  const disk = MemFS.from(P.TREE, 'disk'), out = [];
  const fss = { disk, cons: new DevFS('cons', { cons: { write: (b) => { out.push(...b); return b.length; } } }),
    guestroot: MemFS.from({ dev: {}, usr: {}, tmp: {} }, 'guestroot'), ramfs: MemFS.from({}, 'ramfs') };
  const base = new Namespace(disk); for (const op of P.RECIPES.base) apply(base, op);
  function apply(ns, [verb, a, b, flag]) {
    if (verb === 'mount') return ns.mount(fss[a], b, flag);
    if (verb === 'bind') return ns.bind(a, b, flag);
    if (verb === 'grant') return ns.bind(base.walk(a).at, b, flag);
  }
  const N = { root: disk, cons: fss.cons, out, fss };
  for (const [name, ops] of Object.entries(P.RECIPES)) {
    const rootfs = ops[0][0] === 'root' ? fss[ops[0][1]] : disk;
    const ns = new Namespace(rootfs);
    ops.filter((op) => op[0] !== 'root').slice(0, upto).forEach((op) => apply(ns, op));
    N[name] = ns;
  }
  return N;
};
P.bootCat = (nsName, path) => {
  const { Postbox } = require('book:lib/os4'), { Files } = require('book:lib/fs9');
  const N = P.names(), k = new Postbox(); Files.attach(k);
  k.spawn('cat', P.cat9(path), { ns: N[nsName] });
  const r = k.run();
  return { ...r, cons: String.fromCharCode(...N.out), N };
};
module.exports = P;
