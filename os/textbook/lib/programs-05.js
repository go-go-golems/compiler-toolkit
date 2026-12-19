// lib/programs-05.js — the guest programs of Chapter 5, in WAT (flat form, one instruction per line, no comment lines
// inside functions). OS-2 (lib/os2.js) runs them; checks/05-continuations.js asserts every number.
const P = {};

// Write the letter c, then yield, n times: a process that computes a little and gives the processor away.
P.ticker = (c, n) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "yield" (func $yield))
  (func $start (export "_start") (local $i i32)
    block $done
      loop $next
        local.get $i
        i32.const ${n}
        i32.ge_u
        br_if $done
        i32.const ${c.charCodeAt(0)}
        call $putc
        call $yield
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $next
      end
    end))`;

// Write the letter c, then sleep for t ticks, n times.
P.dozer = (c, t, n) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "os" "sleep" (func $sleep (param i32)))
  (func $start (export "_start") (local $i i32)
    block $done
      loop $next
        local.get $i
        i32.const ${n}
        i32.ge_u
        br_if $done
        i32.const ${c.charCodeAt(0)}
        call $putc
        i32.const ${t}
        call $sleep
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $next
      end
    end))`;

// Count down from n without calling the kernel, then write "!": a process that never gives the processor away
// until it has finished.
P.greedy = (n) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (func $start (export "_start") (local $i i32)
    i32.const ${n}
    local.set $i
    block $done
      loop $next
        local.get $i
        i32.eqz
        br_if $done
        local.get $i
        i32.const 1
        i32.sub
        local.set $i
        br $next
      end
    end
    i32.const 33
    call $putc))`;

// upper, with the read d calls deep: _start calls $f1, which calls $f2, …, and $fd calls os.getc. Each $fk adds
// nothing but a frame, so the depth at which the program waits is d + 1 functions (the import is not counted).
P.deep = (d) => {
  const fs = [];
  for (let k = 1; k <= d; k++) fs.push(`  (func $f${k} (result i32)
    call ${k === d ? '$getc' : '$f' + (k + 1)})`);
  return `(module
  (import "os" "getc" (func $getc (result i32)))
  (import "os" "putc" (func $putc (param i32)))
${fs.map((f) => f + '\n').join('')}  (func $start (export "_start") (local $c i32)
    block $done
      loop $next
        call ${d ? '$f1' : '$getc'}
        local.tee $c
        i32.const 0
        i32.lt_s
        br_if $done
        local.get $c
        i32.const 97
        i32.sub
        i32.const 26
        i32.lt_u
        if
          local.get $c
          i32.const 32
          i32.sub
          local.set $c
        end
        local.get $c
        call $putc
        br $next
      end
    end))`;
};

module.exports = P;
