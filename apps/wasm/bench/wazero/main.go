// Command bench-wazero times an exported function of a Wasm module under wazero, and prints one line of JSON in the
// shape of the native driver's (../driver/native.c), plus the compile and instantiation times.
//
//	bench-wazero -wasm M.wasm -n N [-runs R] [-warmup W] [-engine compiler|interpreter] [-name NAME]
//
// For each invocation it makes a new runtime (wazero's optimizing compiler, wazevo, or its interpreter), compiles the
// module (timed: compile_ns), instantiates it (timed: instantiate_ns), calls bench_run(n) W times untimed, then R
// times, each timed alone. The checksum is a decimal string; an i32 result is taken as its low 32 bits.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"runtime"
	"runtime/debug"
	"sort"
	"time"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
)

type result struct {
	Name          string  `json:"name"`
	Engine        string  `json:"engine"`
	File          string  `json:"file"`
	N             uint32  `json:"n"`
	Result        string  `json:"result"`
	Checksum      string  `json:"checksum"`
	Warmup        int     `json:"warmup"`
	Runs          int     `json:"runs"`
	TimesNs       []int64 `json:"times_ns"`
	MedianNs      int64   `json:"median_ns"`
	MinNs         int64   `json:"min_ns"`
	MaxNs         int64   `json:"max_ns"`
	CompileNs     int64   `json:"compile_ns"`
	InstantiateNs int64   `json:"instantiate_ns"`
	Go            string  `json:"go"`
	Wazero        string  `json:"wazero"`
}

func fail(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "bench-wazero: "+format+"\n", args...)
	os.Exit(1)
}

func wazeroVersion() string {
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, dep := range info.Deps {
			if dep.Path == "github.com/tetratelabs/wazero" {
				return dep.Version
			}
		}
	}
	return "unknown"
}

func main() {
	wasmPath := flag.String("wasm", "", "the module")
	n := flag.Uint("n", 0, "the argument of bench_run")
	runs := flag.Int("runs", 5, "timed calls")
	warmup := flag.Int("warmup", 1, "untimed calls before the timed ones")
	engine := flag.String("engine", "compiler", "compiler (wazevo) or interpreter")
	name := flag.String("name", "", "the benchmark's name, copied into the output")
	flag.Parse()
	if *wasmPath == "" || *runs < 1 || *warmup < 0 || *n > 0xffffffff {
		flag.Usage()
		os.Exit(2)
	}

	bin, err := os.ReadFile(*wasmPath)
	if err != nil {
		fail("%v", err)
	}
	var cfg wazero.RuntimeConfig
	switch *engine {
	case "compiler":
		cfg = wazero.NewRuntimeConfigCompiler()
	case "interpreter":
		cfg = wazero.NewRuntimeConfigInterpreter()
	default:
		fail("unknown engine %q", *engine)
	}

	ctx := context.Background()
	rt := wazero.NewRuntimeWithConfig(ctx, cfg)
	defer rt.Close(ctx)

	t0 := time.Now()
	compiled, err := rt.CompileModule(ctx, bin)
	compileNs := time.Since(t0).Nanoseconds()
	if err != nil {
		fail("compile %s: %v", *wasmPath, err)
	}
	t0 = time.Now()
	mod, err := rt.InstantiateModule(ctx, compiled, wazero.NewModuleConfig().WithName("bench"))
	instantiateNs := time.Since(t0).Nanoseconds()
	if err != nil {
		fail("instantiate %s: %v", *wasmPath, err)
	}

	fn := mod.ExportedFunction("bench_run")
	if fn == nil {
		fail("%s does not export bench_run", *wasmPath)
	}
	def := fn.Definition()
	params, results := def.ParamTypes(), def.ResultTypes()
	if len(params) != 1 || params[0] != api.ValueTypeI32 || len(results) != 1 ||
		(results[0] != api.ValueTypeI32 && results[0] != api.ValueTypeI64) {
		fail("bench_run has type %v -> %v, want [i32] -> [i32] or [i64]", params, results)
	}
	is64 := results[0] == api.ValueTypeI64

	stack := make([]uint64, 1)
	call := func() uint64 {
		stack[0] = uint64(uint32(*n))
		if err := fn.CallWithStack(ctx, stack); err != nil {
			fail("bench_run(%d): %v", *n, err)
		}
		if is64 {
			return stack[0]
		}
		return uint64(uint32(stack[0]))
	}

	var first uint64
	for i := 0; i < *warmup; i++ {
		first = call()
	}
	runtime.GC()

	times := make([]int64, *runs)
	var checksum uint64
	for i := 0; i < *runs; i++ {
		t := time.Now()
		c := call()
		times[i] = time.Since(t).Nanoseconds()
		if (i == 0 && *warmup > 0 && c != first) || (i > 0 && c != checksum) {
			fail("%s: checksum changed between calls", *wasmPath)
		}
		checksum = c
	}
	sorted := append([]int64(nil), times...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })
	median := sorted[*runs/2]
	if *runs%2 == 0 {
		median = (sorted[*runs/2-1] + sorted[*runs/2]) / 2
	}

	resultType := "i32"
	if is64 {
		resultType = "i64"
	}
	out, err := json.Marshal(result{
		Name: *name, Engine: "wazero-" + *engine, File: *wasmPath, N: uint32(*n), Result: resultType,
		Checksum: fmt.Sprint(checksum), Warmup: *warmup, Runs: *runs, TimesNs: times, MedianNs: median,
		MinNs: sorted[0], MaxNs: sorted[*runs-1], CompileNs: compileNs, InstantiateNs: instantiateNs,
		Go: runtime.Version(), Wazero: wazeroVersion(),
	})
	if err != nil {
		fail("%v", err)
	}
	fmt.Println(string(out))
}
