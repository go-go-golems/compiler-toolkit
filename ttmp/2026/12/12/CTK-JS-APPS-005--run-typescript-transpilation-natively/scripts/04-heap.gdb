# CTK x86-64 only. See apps/js/src/rtq/lib.ts GLOBAL and the generated
# AllocateContext(parent, length) with length in esi on the SysV ABI.
set pagination off
set confirm off
set disable-randomization off
break wasi-host.c:1000
run
set $g = inst->globals
set $contexts = 0
set $slots = 0
set $largest = 0
define report
  printf "heap %d %d %d %d %d %d\n", (int)*$g[12].ptr, (int)*$g[0].ptr, (int)*$g[7].ptr, (int)*$g[8].ptr, (int)*$g[9].ptr, (int)*$g[10].ptr
end
report
break *AllocateContext
commands
  silent
  set $contexts = $contexts + 1
  set $slots = $slots + $esi
  if $esi > $largest
    set $largest = $esi
  end
  continue
end
break *CollectGarbage
commands
  silent
  report
  continue
end
break ctkw_memory_grow
commands
  silent
  report
  continue
end
break write_profile
commands
  silent
  report
  printf "contexts %d slots %d largest %d\n", $contexts, $slots, $largest
  continue
end
continue
