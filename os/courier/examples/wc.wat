;; wc: count the lines and bytes of /home/ada/log.txt, reading 32 bytes at a time and writing a dot to the console
;; after each read. Then print "lines bytes". Chapter 18 of the textbook moves this program between two machines
;; (os/textbook/lib/programs-16.js). $num prints a number in decimal, building its digits below address 128.
(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "open" (func $open (param i32 i32) (result i32)))
  (import "os" "read" (func $read (param i32 i32 i32) (result i32)))
  (import "os" "close" (func $close (param i32) (result i32)))
  (memory 1)
  (data (i32.const 0) "/home/ada/log.txt")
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
    i32.const 17
    call $open
    local.set $h
    block $eof
      loop $chunk
        local.get $h
        i32.const 256
        i32.const 32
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
    call $putc))
