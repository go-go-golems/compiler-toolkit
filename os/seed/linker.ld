ENTRY(_start)
PHDRS {
  code PT_LOAD FLAGS(5);
  data PT_LOAD FLAGS(6);
}
SECTIONS {
  . = 1M;
  .multiboot : { KEEP(*(.multiboot)) } :code
  .text : { *(.text*) } :code
  .rodata : { *(.rodata*) } :code
  . = ALIGN(4096);
  .data : { *(.data*) } :data
  .bss : { *(.bss*) *(COMMON) } :data
  /DISCARD/ : { *(.comment) *(.eh_frame*) }
}
