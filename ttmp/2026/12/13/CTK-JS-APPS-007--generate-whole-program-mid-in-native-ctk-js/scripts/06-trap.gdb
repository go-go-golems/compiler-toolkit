set pagination off
set confirm off
set disable-randomization off
break wasi-host.c:1000
run
set $g = inst->globals
define heap
  printf "heap %d %d %d %d %d %d\n", (int)*$g[12].ptr, (int)*$g[0].ptr, (int)*$g[7].ptr, (int)*$g[8].ptr, (int)*$g[9].ptr, (int)*$g[10].ptr
end
break *CollectGarbage
commands
  silent
  heap
  continue
end
break ctkw_trap
continue
heap
python
import gdb
lo,hi=[int(gdb.parse_and_eval('(long)&__ctkw_text_'+name)) for name in ['start','end']]
for i in range(240):
  w=int(gdb.parse_and_eval('((unsigned long*)$rsp)[%d]'%i))
  if lo<=w<hi: print(i,gdb.execute('info symbol %d'%w,to_string=True).split(' in section')[0])
end
