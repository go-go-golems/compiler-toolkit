# For the recorded Linux x64 build. Locate the direct function again if the
# program changes. The address at rsp on function entry is its return PC.
set pagination off
set confirm off
set disable-randomization off
break wasi-host.c:1000
run
tbreak *__ctkw_f313
continue
printf "direct input EDX = %d\n", $edx
tbreak **(unsigned long*)$rsp
continue
printf "direct return XMM0 low double = %g\n", $xmm0.v2_double[0]
tbreak *ConsoleLog
continue
printf "ConsoleLog argc = %d, argv[0] = 0x%016lx\n", $ecx, *(unsigned long*)($r15+$r8d)
continue
