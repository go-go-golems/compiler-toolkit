CC = gcc
QEMU = qemu-system-x86_64
FLAGS = -m32 -Os -ffreestanding -fno-pie -fno-stack-protector -fno-asynchronous-unwind-tables -Wall -Wextra -Werror
.PHONY: run
dist/seed.elf: dist/boot.o dist/kernel.o linker.ld
	ld -m elf_i386 -T linker.ld -o $@ dist/boot.o dist/kernel.o
	grub-file --is-x86-multiboot $@
dist/boot.o: boot.S
	mkdir -p dist
	$(CC) $(FLAGS) -c -o $@ $<
dist/kernel.o: kernel.c
	mkdir -p dist
	$(CC) $(FLAGS) -fstack-usage -c -o $@ $<
run: dist/seed.elf
	@code=0; $(QEMU) -accel tcg -kernel $< -display none -monitor none -no-reboot \
	  -nic none -serial stdio -device isa-debug-exit,iobase=0xf4,iosize=4 || code=$$?; \
	  test "$$code" = 33
