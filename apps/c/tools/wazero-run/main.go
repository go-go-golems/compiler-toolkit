// Command wazero-run runs a WASI command (a module exporting _start, such as ctk-c makes from a program with main)
// under wazero, the third engine of ctk-c's conformance runs, with wazero's own wasi_snapshot_preview1.
//
//	wazero-run [-interp] MODULE.wasm ARGV0 [ARG…]
//
// The program's argv is ARGV0 ARG…, its environment is empty, its stdin, stdout and stderr are the process's, and
// its clocks are the system's. The exit code is proc_exit's (0 when _start returns); a trap prints
// `wasm trap: MESSAGE` on stderr and exits 134, as ctk-c's other two engines do. -interp uses wazero's interpreter
// instead of its compiler.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/imports/wasi_snapshot_preview1"
	"github.com/tetratelabs/wazero/sys"
)

func main() {
	interp := flag.Bool("interp", false, "use wazero's interpreter instead of its compiler")
	flag.Parse()
	if flag.NArg() < 2 {
		fmt.Fprintln(os.Stderr, "usage: wazero-run [-interp] MODULE.wasm ARGV0 [ARG…]")
		os.Exit(2)
	}
	bytes, err := os.ReadFile(flag.Arg(0))
	if err != nil {
		fmt.Fprintf(os.Stderr, "wazero-run: %v\n", err)
		os.Exit(2)
	}
	ctx := context.Background()
	cfg := wazero.NewRuntimeConfig()
	if *interp {
		cfg = wazero.NewRuntimeConfigInterpreter()
	}
	r := wazero.NewRuntimeWithConfig(ctx, cfg)
	defer r.Close(ctx)
	wasi_snapshot_preview1.MustInstantiate(ctx, r)
	compiled, err := r.CompileModule(ctx, bytes)
	if err != nil {
		fmt.Fprintf(os.Stderr, "wazero-run: compile: %v\n", err)
		os.Exit(2)
	}
	mc := wazero.NewModuleConfig().
		WithArgs(flag.Args()[1:]...).
		WithStdin(os.Stdin).
		WithStdout(os.Stdout).
		WithStderr(os.Stderr).
		WithSysWalltime().
		WithSysNanotime()
	_, err = r.InstantiateModule(ctx, compiled, mc) // runs _start
	if err != nil {
		var exit *sys.ExitError
		if errors.As(err, &exit) {
			os.Exit(int(exit.ExitCode()))
		}
		fmt.Fprintf(os.Stderr, "wasm trap: %v\n", err)
		os.Exit(134)
	}
}
