  .intel_syntax noprefix
  .text
__ctkw_text_start:
  .p2align 4
__ctkw_f1:
.L__ctkw_f1_0:
  xor eax, eax
  cmp edi, 0
  jbe .L__ctkw_f1_2
.L__ctkw_f1_1:
  mov BYTE PTR [r15 + rax + 1024], 1
  lea eax, [rax + 1]
  cmp eax, edi
  jb .L__ctkw_f1_1
.L__ctkw_f1_2:
  mov eax, 1024
  mov BYTE PTR [r15 + rax + 1], 0
  mov BYTE PTR [r15 + rax], 0
  mov eax, 2
  cmp rdi, 4
  jbe .L__ctkw_f1_7
.L__ctkw_f1_3:
  movzx ecx, BYTE PTR [r15 + rax + 1024]
  test ecx, ecx
  je .L__ctkw_f1_6
.L__ctkw_f1_4:
  mov rcx, rax
  imul ecx, eax
  cmp ecx, edi
  jae .L__ctkw_f1_6
.L__ctkw_f1_5:
  mov BYTE PTR [r15 + rcx + 1024], 0
  lea ecx, [rcx + rax]
  cmp ecx, edi
  jb .L__ctkw_f1_5
.L__ctkw_f1_6:
  lea eax, [rax + 1]
  mov rcx, rax
  imul rcx, rcx
  cmp rcx, rdi
  jb .L__ctkw_f1_3
.L__ctkw_f1_7:
  xor eax, eax
  cmp edi, 0
  jbe .L__ctkw_f1_10
.L__ctkw_f1_8:
  mov rcx, rax
.L__ctkw_f1_9:
  movzx edx, BYTE PTR [r15 + rcx + 1024]
  lea eax, [rax + rdx]
  lea ecx, [rcx + 1]
  cmp ecx, edi
  jb .L__ctkw_f1_9
.L__ctkw_f1_10:
  ret
  .p2align 4
__ctkw_f2:
  push rbx
  push rbp
  push r12
.L__ctkw_f2_0:
  mov r12, rdi
  xor ebx, ebx
  cmp r12d, 0
  jbe .L__ctkw_f2_3
.L__ctkw_f2_1:
  mov rbp, rbx
.L__ctkw_f2_2:
  mov edi, 8388608
  mov rax, rbp
  and eax, 255
  sub edi, eax
  call __ctkw_f1
  xor eax, ebx
  imul eax, eax, -1640531535
  mov rbx, rax
  shr ebx, 16
  xor ebx, eax
  lea ebp, [rbp + 1]
  cmp ebp, r12d
  jb .L__ctkw_f2_2
.L__ctkw_f2_3:
  mov rax, rbx
  pop r12
  pop rbp
  pop rbx
  ret
  .p2align 4
__ctkw_f0:
.L__ctkw_f0_0:
  xor edi, esi
  imul ecx, edi, -1640531535
  mov rax, rcx
  shr eax, 16
  xor eax, ecx
  ret
  .p2align 4
__ctkw_a2:
  push rbp
  mov rbp, rsp
  push rbx
  push r15
  mov rbx, rdi
  mov r15, QWORD PTR [rip + __ctkw_ctx + 0]
  mov rdi, QWORD PTR [rbx + 0]
  call __ctkw_f2
  mov QWORD PTR [rbx], rax
  lea rsp, [rbp - 16]
  pop r15
  pop rbx
  pop rbp
  ret
  .globl bench_run
  .type bench_run, @function
  .p2align 4
bench_run:
  mov edi, edi
  push r15
  mov r15, QWORD PTR [rip + __ctkw_ctx + 0]
  call __ctkw_f2
  pop r15
  ret
  .globl bench_init
  .type bench_init, @function
bench_init:
  lea rdi, [rip + .Ldesc]
  jmp ctkw_init_standalone@PLT
__ctkw_text_end:
  .section .rodata
  .section .data.rel.ro,"aw"
  .p2align 3
  .globl ctkw_module_desc
  .type ctkw_module_desc, @object
  .p2align 3
ctkw_module_desc:
.Ldesc:
  .quad 1
  .quad 240
  .quad __ctkw_ctx
  .quad 2
  .quad .Ld_types0
  .quad 0
  .quad .Ld_imports5
  .quad 3
  .quad .Ld_code6
  .quad .Ld_ftype7
  .quad .Ld_arrays8
  .quad 0
  .quad .Ld_tables9
  .quad 1
  .quad 130
  .quad 18446744073709551615
  .quad 2
  .quad .Ld_globals10
  .quad 3
  .quad .Ld_exports11
  .quad 0
  .quad .Ld_elems15
  .quad 0
  .quad .Ld_datas16
  .quad 18446744073709551615
  .quad 1
  .quad 64
  .quad 64
  .quad 64
  .quad 80
  .quad 96
  .quad __ctkw_text_start
  .quad __ctkw_text_end
  .quad 0
  .quad 0
  .quad 0
  .quad 0
  .quad .Ld_s17
.Ld_types0:
  .quad 2
  .quad 1
  .quad .Ld_tp1
  .quad .Ld_tr2
  .quad 1
  .quad 1
  .quad .Ld_tp3
  .quad .Ld_tr4
.Ld_imports5:
.Ld_exports11:
  .quad 6
  .quad .Ld_s12
  .quad 2
  .quad 0
  .quad 11
  .quad .Ld_s13
  .quad 3
  .quad 1
  .quad 9
  .quad .Ld_s14
  .quad 0
  .quad 2
.Ld_elems15:
.Ld_datas16:
.Ld_tp1:
  .byte 127, 127, 0
.Ld_tr2:
  .byte 127, 0
.Ld_tp3:
  .byte 127, 0
.Ld_tr4:
  .byte 127, 0
.Ld_code6:
  .quad __ctkw_f0
  .quad __ctkw_f1
  .quad __ctkw_f2
.Ld_ftype7:
  .quad 0
  .quad 1
  .quad 1
.Ld_arrays8:
  .quad 0
  .quad 0
  .quad __ctkw_a2
.Ld_tables9:
.Ld_globals10:
  .quad 127
  .quad 1
  .quad 65
  .quad 8455184
  .quad 127
  .quad 0
  .quad 65
  .quad 8455200
.Ld_s12:
  .byte 109, 101, 109, 111, 114, 121, 0
.Ld_s13:
  .byte 95, 95, 104, 101, 97, 112, 95, 98, 97, 115, 101, 0
.Ld_s14:
  .byte 98, 101, 110, 99, 104, 95, 114, 117, 110, 0
.Ld_s17:
  .byte 115, 105, 101, 118, 101, 45, 99, 116, 107, 99, 0
  .bss
  .p2align 6
__ctkw_ctx:
  .zero 240
  .section .note.GNU-stack,"",@progbits
