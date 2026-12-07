// about.ts — the About view's text: what the page is, how it works, and the licences of what it ships.

export const ABOUT = `# The ctk workbench

This page compiles C with **ctk-c**, the C compiler of the
[compiler toolkit](https://github.com/go-go-golems/compiler-toolkit), in your browser. There is no server behind
it: the compiler, the C library and the projects' sources are inside this one HTML file.

## What happens when you compile

1. ctk-c's front end preprocesses, parses and analyzes each translation unit;
2. the C library (wasi-libc, with ctk-c's overlay) is linked as a static archive is: only the members the program
   needs are compiled with it;
3. the program is lowered to **mid**, the toolkit's SSA IR on blocks with parameters;
4. mid's optimizer runs its passes on every function: inline, simplify, tail recursion, gvn, licm, idiom, promote,
   unswitch, strength reduction; functions nothing reaches any more are removed;
5. a backend makes the output: **Wasm** (the structurizer, then the encoder), which this page runs, or **x86-64**,
   **AArch64** or **RV32** assembly to read (the RV32 backend makes code images for the ESP32-P4).

The compiler runs in a Web Worker, so the page stays responsive; Cancel stops it.

## The views

- **Projects**: built-in projects (examples, SQLite, Doom) and yours. Your edits are kept in this browser
  (IndexedDB) as an overlay on the built-in files; Reset brings the originals back.
- **Files**, **Editor**, **Source**: the project's files, and the library headers a compile read. In Source, lines
  that the shown IR came from are marked; click a line to find its IR.
- **Settings**: translation units, include directories, macros, the optimizer, the traced functions, the run's
  arguments and stdin.
- **Passes**: every stage of the compile with its time and how often it ran (a pass runs once per function), then
  the steps of the traced function.
- **IR**: a traced function's IR after any step, or the step's **diff**. Click a value for its lineage; click a
  position (file:line) for the source.
- **CFG**: the function's control-flow graph at that step.
- **Lineage**: where a value came from: the passes and rewrite rules that made and changed it (the toolkit records
  them all), the values it was made from, back to the C source.
- **Output**: the Wasm text or the assembly for the target chosen in the header (made on demand).
- **Run**: the Wasm output running: a terminal, a SQL console, or Doom in a canvas.

## Offline and private

The page's Content-Security-Policy lets only its own scripts run and allows no network access, except to the page's
own origin (a hosted page may fetch Doom's WAD from beside itself). Nothing you type leaves your browser.

## Licences

- ctk-c, the toolkit, mid, the backends and this workbench: MIT.
- **doomgeneric** (Doom's source, id Software's released code with ozkl's doomgeneric port): **GPL-2.0**. Its full
  source is in this page (the Doom project's files, with \`doomgeneric/LICENSE\`).
- **Freedoom** (the game data, \`freedoom1.wad\`): BSD-3-Clause. Not in \`workbench.html\`: it is loaded from beside the
  page, from a file you give it, or comes inside \`workbench-full.html\`.
- **SQLite**: public domain.
- **wasi-libc** (musl, cloudlibc, dlmalloc and the WASI layer): MIT, Apache-2.0 with the LLVM exception, and musl's
  and cloudlibc's licences; their files are inside the C library's blob.
- The design of this page is ported from IR Workbench (MIT).
`;
