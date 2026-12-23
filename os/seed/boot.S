/* Multiboot 0.6.96, section 3.1. The linker keeps this before executable code. */
.section .multiboot,"a"
.balign 4
.long 0x1badb002, 0, -0x1badb002

.section .bss
.balign 16
stack:
.skip 4096                     /* one page, stack usage reported by the C build */
stack_top:

.section .text
.global _start
_start:
    cli
    cld
    mov $stack_top, %esp
    sub $12, %esp              /* align to 16 before the C call, including EAX */
    push %eax
    call kernel_main
1:  hlt
    jmp 1b
.section .note.GNU-stack,"",@progbits
