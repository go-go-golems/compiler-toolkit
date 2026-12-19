// lib/programs-16.js — the guest programs of Chapter 16, in WAT. They use the file calls of an OS-1-style kernel
// (lib/net16.js): os.open(path, len) → handle, os.read(h, buf, len) → n, os.write(h, buf, len) → n, os.close(h),
// and the console calls os.putc and os.getc. Handles 0, 1 and 2 are standard input, output and error.
const P = {};

// cat(path, k): copy a file to standard output, k bytes per read. The path is at address 0, the buffer at 256.
P.cat = (path = '/home/ada/notes.txt', k = 64) => `(module
  (import "os" "open" (func $open (param i32 i32) (result i32)))
  (import "os" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "os" "write" (func $write (param i32 i32 i32) (result i32)))
  (import "os" "close" (func $close (param i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "${path}")
  (func $start (export "_start") (local $h i32) (local $n i32)
    i32.const 0
    i32.const ${path.length}
    call $open
    local.set $h
    block $done
      loop $next
        local.get $h
        i32.const 256
        i32.const ${k}
        call $read
        local.tee $n
        i32.const 0
        i32.le_s
        br_if $done
        i32.const 1
        i32.const 256
        local.get $n
        call $write
        drop
        br $next
      end
    end
    local.get $h
    call $close
    drop))`;

// wc: count the lines and bytes of /home/ada/log.txt, reading 32 bytes at a time and writing a dot to the console
// after each read; then print "lines bytes". $num prints a number in decimal, building its digits below address 128.
P.wc = (path = '/home/ada/log.txt', k = 32) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "open" (func $open (param i32 i32) (result i32)))
  (import "os" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "os" "close" (func $close (param i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "${path}")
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
  (func $start (export "_start") (local $h i32) (local $n i32) (local $i i32) (local $lines i32) (local $bytes i32)
    i32.const 0
    i32.const ${path.length}
    call $open
    local.set $h
    block $eof
      loop $chunk
        local.get $h
        i32.const 256
        i32.const ${k}
        call $read
        local.tee $n
        i32.const 0
        i32.le_s
        br_if $eof
        local.get $bytes
        local.get $n
        i32.add
        local.set $bytes
        i32.const 0
        local.set $i
        block $scanned
          loop $scan
            local.get $i
            local.get $n
            i32.ge_u
            br_if $scanned
            local.get $i
            i32.const 256
            i32.add
            i32.load8_u
            i32.const 10
            i32.eq
            local.get $lines
            i32.add
            local.set $lines
            local.get $i
            i32.const 1
            i32.add
            local.set $i
            br $scan
          end
        end
        i32.const 46
        call $putc
        br $chunk
      end
    end
    local.get $h
    call $close
    drop
    i32.const 10
    call $putc
    local.get $lines
    call $num
    i32.const 32
    call $putc
    local.get $bytes
    call $num
    i32.const 10
    call $putc))`;

// journal(n): append the line "entry\\n" n times to /home/ada/journal.txt and write a dot to the console for each
// write that succeeded and an ! for each that returned an error.
P.journal = (n = 100) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "open" (func $open (param i32 i32) (result i32)))
  (import "os" "write" (func $write (param i32 i32 i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "/home/ada/journal.txt")
  (data (i32.const 64) "entry\\n")
  (func $start (export "_start") (local $h i32) (local $k i32)
    i32.const 0
    i32.const 21
    call $open
    local.set $h
    block $done
      loop $next
        local.get $k
        i32.const ${n}
        i32.ge_u
        br_if $done
        i32.const 46
        i32.const 33
        local.get $h
        i32.const 64
        i32.const 6
        call $write
        i32.const 0
        i32.ge_s
        select
        call $putc
        local.get $k
        i32.const 1
        i32.add
        local.set $k
        br $next
      end
    end))`;

module.exports = P;
