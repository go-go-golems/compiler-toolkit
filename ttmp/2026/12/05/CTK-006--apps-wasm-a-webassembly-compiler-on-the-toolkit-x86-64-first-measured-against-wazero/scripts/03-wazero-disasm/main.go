// 03-wazero-disasm: writes out the x86-64 machine code that wazero v1.9.0's optimizing compiler (wazevo) generates
// for each function of a module, without changing wazero's source.
//
// Built with `-tags perfmap`, wazero writes /tmp/perf-<pid>.map with the address and size of every block it compiles
// (wazevoapi/perfmap_enabled.go; amd64/machine.go Encode). This program compiles the module, reads that map, copies
// each function's bytes from its own memory (wazero maps code read+execute), and writes OUT/<function>.bin and
// OUT/<function>.blocks (the block labels and their offsets). 03-wazero-disasm.sh disassembles them.
//
//	go run -tags perfmap . MODULE.wasm OUT_DIR
package main

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"unsafe"

	"github.com/tetratelabs/wazero"
)

type block struct {
	addr, size uint64
	label      string
}

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: wazero-disasm MODULE.wasm OUT_DIR")
		os.Exit(2)
	}
	bin, err := os.ReadFile(os.Args[1])
	if err != nil {
		panic(err)
	}
	outDir := os.Args[2]
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		panic(err)
	}

	ctx := context.Background()
	rt := wazero.NewRuntimeWithConfig(ctx, wazero.NewRuntimeConfigCompiler())
	defer rt.Close(ctx)
	compiled, err := rt.CompileModule(ctx, bin)
	if err != nil {
		panic(err)
	}

	mapPath := fmt.Sprintf("/tmp/perf-%d.map", os.Getpid())
	defer os.Remove(mapPath)
	f, err := os.Open(mapPath)
	if err != nil {
		panic(fmt.Errorf("no perf map (was this built with -tags perfmap?): %w", err))
	}
	defer f.Close()

	// Lines: "<hex addr> <hex size> <name>"; a function's blocks are named "[i/N]fname:::::Lk".
	funcs := map[string][]block{}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		parts := strings.SplitN(sc.Text(), " ", 3)
		if len(parts) != 3 {
			continue
		}
		fn, label, ok := strings.Cut(parts[2], ":::::")
		if !ok {
			continue // an entry preamble or trampoline, not a function's block
		}
		addr, _ := strconv.ParseUint(parts[0], 16, 64)
		size, _ := strconv.ParseUint(parts[1], 16, 64)
		funcs[fn] = append(funcs[fn], block{addr, size, label})
	}

	unsafeName := regexp.MustCompile(`[^A-Za-z0-9_.-]+`)
	names := make([]string, 0, len(funcs))
	for fn := range funcs {
		names = append(names, fn)
	}
	sort.Strings(names)
	for _, fn := range names {
		blocks := funcs[fn]
		sort.Slice(blocks, func(i, j int) bool { return blocks[i].addr < blocks[j].addr })
		lo, hi := blocks[0].addr, uint64(0)
		for _, b := range blocks {
			if b.addr+b.size > hi {
				hi = b.addr + b.size
			}
		}
		code := unsafe.Slice((*byte)(unsafe.Pointer(uintptr(lo))), hi-lo)
		base := filepath.Join(outDir, strings.Trim(unsafeName.ReplaceAllString(fn, "_"), "_"))
		if err := os.WriteFile(base+".bin", code, 0o644); err != nil {
			panic(err)
		}
		var labels strings.Builder
		fmt.Fprintf(&labels, "# %s at %#x, %d bytes\n", fn, lo, hi-lo)
		for _, b := range blocks {
			fmt.Fprintf(&labels, "%#x +%#x %s (%d bytes)\n", b.addr, b.addr-lo, b.label, b.size)
		}
		if err := os.WriteFile(base+".blocks", []byte(labels.String()), 0o644); err != nil {
			panic(err)
		}
		fmt.Printf("%s %#x %d %s.bin\n", fn, lo, hi-lo, base)
	}
	runtime.KeepAlive(compiled)
}
