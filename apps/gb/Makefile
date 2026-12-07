# gb-riscv32 — host builds: the emulator, its profiling build, and the CPU test. The firmware is an ESP-IDF project in
# firmware/; the compiler is TypeScript that node runs directly (compiler/, `npm run`).
CC ?= cc
CFLAGS ?= -std=gnu11 -O2 -g -Wall -Wextra -Wno-unused-parameter
RT_SRC := runtime/gb_core.c runtime/gb_ppu.c runtime/gb_interp.c runtime/gb_run.c runtime/ppu_span.c runtime/gb_script.c \
          runtime/gb_apu.c
RT_HDR := runtime/gb.h runtime/gb_apu.h runtime/gb_cpu.h runtime/ppu_span.h runtime/gb_script.h runtime/gen/interp_ops.inc
B := build
# the compiler runs on the toolkit's sources in the workspace (packages/toolkit, the ctk-source condition)
NODE := node --conditions=ctk-source

.PHONY: all host gen clean cpu-test image-tool pie-test
all: host

# the interpreter's cases, generated from the instruction table
gen: runtime/gen/interp_ops.inc
runtime/gen/interp_ops.inc: compiler/sm83/sm83.ts compiler/sm83/gen-interp.ts
	$(NODE) compiler/sm83/gen-interp.ts

host: $(B)/host/gbrv-host $(B)/host/gbrv-host-profile

$(B)/host/gbrv-host: $(RT_SRC) $(RT_HDR) host/main.c
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -Iruntime $(RT_SRC) host/main.c -o $@

# with GB_PROFILE: --profile FILE writes what executed, for the compiler's discovery
$(B)/host/gbrv-host-profile: $(RT_SRC) $(RT_HDR) host/main.c
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -DGB_PROFILE -Iruntime $(RT_SRC) host/main.c -o $@

# The SM83 instruction semantics against the specification (compiler/sm83/spec.ts): tests/cpu/gen-vectors.ts makes
# single-instruction vectors with the spec, tests/cpu/check-meta.ts checks the table's metadata (len, maxcyc, writes,
# kind, targets, conditions, defs), and tests/cpu/cpu_vectors.c replays the vectors through the interpreter, built
# twice: with logged bus accesses (-DGB_TEST_BUS: access times) and with the production ones.
SPEC := compiler/sm83/spec.ts compiler/sem/core.ts
CPU_VEC := $(B)/cpu-vectors/vectors.bin
CPU_BINS := $(B)/cpu-test/cpu_vectors_bus $(B)/cpu-test/cpu_vectors_flat

$(CPU_VEC): tests/cpu/gen-vectors.ts compiler/sm83/sm83.ts $(SPEC)
	$(NODE) tests/cpu/gen-vectors.ts $@

$(B)/cpu-test/cpu_vectors_bus: $(RT_SRC) $(RT_HDR) tests/cpu/cpu_vectors.c
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -DGB_TEST_BUS -Iruntime $(RT_SRC) tests/cpu/cpu_vectors.c -o $@

$(B)/cpu-test/cpu_vectors_flat: $(RT_SRC) $(RT_HDR) tests/cpu/cpu_vectors.c
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -Iruntime $(RT_SRC) tests/cpu/cpu_vectors.c -o $@

cpu-test: $(CPU_VEC) $(CPU_BINS)
	@st=0; \
	$(NODE) tests/cpu/check-meta.ts || st=1; \
	$(B)/cpu-test/cpu_vectors_bus $(CPU_VEC) || st=1; \
	$(B)/cpu-test/cpu_vectors_flat $(CPU_VEC) --show 0 || st=1; \
	if [ $$st -eq 0 ]; then echo "cpu-test: PASS"; else echo "cpu-test: FAIL"; fi; exit $$st

clean:
	rm -rf $(B)

# the image loader (runtime/gb_image.c) on the host, for tests/image/
image-tool: $(B)/tests/image_tool
$(B)/tests/image_tool: runtime/gb_image.c runtime/gb_image.h runtime/gb_abi.h runtime/gb.h tests/image/image_tool.c
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -Iruntime runtime/gb_image.c tests/image/image_tool.c -o $@

# the PIE renderer on the host, its operations emulated (tests/pie/pie_check.c includes runtime/ppu_span_pie.c)
pie-test: $(B)/tests/pie_check
	$(B)/tests/pie_check 1 2000
$(B)/tests/pie_check: tests/pie/pie_check.c runtime/ppu_span_pie.c runtime/ppu_span.c runtime/ppu_span.h
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -DGBRV_PIE -Iruntime tests/pie/pie_check.c runtime/ppu_span.c -o $@
