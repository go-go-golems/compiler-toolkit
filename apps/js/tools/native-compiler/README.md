# Native CTK JavaScript compiler for Linux x86-64

Build the compiler once with Node. Then use the native compiler and the system assembler/linker for each bundled UTF-8 JavaScript file. Run from the repository root with the workspace dependencies installed. The build needs a large host heap. The APPS-009 build peaked at about 12.54 GiB of resident memory (13,147,220 KiB at f513789). Use a dedicated output directory in the worktree.

```sh
tool=apps/js/tools/native-compiler
out="$PWD/$tool/work"
mkdir -p "$out"
batch env TMPDIR="$out" node --conditions=ctk-source --stack-size=4000 \
  --max-old-space-size=24576 "$tool/build.mjs" "$out"
printf '%s\n' 'function add(a,b){return a+b} console.log(add(20,22))' > "$out/example.js"
batch "$tool/ctk-js" "$out" "$out/example.js" "$out/example.so"
"$out/ctkc-wasi" "$out/example.so" example
```

The last command prints `42`. Keep the output directory in place. The shared objects link against `libctkwasm.so` in this directory. The compiler reads the complete script from standard input. It writes assembly to standard output and progress and refusal messages to standard error. The wrapper leaves the assembly next to the target with a `.s` suffix. It returns failure if the compiler does not write its final completion comment. Check the command's exit status before running any existing target at the same path.

```sh
batch "$out/ctkc-wasi" "$out/compiler.so" compiler < "$out/example.js" > "$out/example.s"
```

Use the wrapper for ordinary compilation. The raw host can return normally after an uncaught JS exception. The wrapper checks that the final assembler comment exists before calling `cc`.

## Scope

- Inputs are self-contained scripts supported by CTK's source frontend and runtime. Bundle package dependencies before compiling. The tool does not provide Node's filesystem, module loader or event loop.
- Source functions are translated independently through generic TJS and Mid to x64. There is no training run, body allowlist or profile-directed specialization. Static context sizes come from the source frontend.
- Look at diagnostics even if the output matches. An unsupported function can be unentered on a particular input. A refusal is a limit on the available behavior.
- The compiler keeps the full input bytecode, runtime and image in memory. Each individual function must fit in the compiler's heap. The shell script, host support library and generated code are for trusted local development.

The experiment and complete replay commands live in CTK-JS-APPS-009 under `ttmp/2026/12/13`.
