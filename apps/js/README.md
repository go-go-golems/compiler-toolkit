# ctk-js: a JavaScript engine on the compiler toolkit, in the shape of V8

[Browser application roadmap](ROADMAP.md) · [Language tickets and designs](ROADMAP.md#tickets-and-designs) · [Command line](#running-the-cli) · [Browser examples](../workbench/projects/js/README.md) · [Compare passes](../workbench/README.md#compare-two-js-optimization-runs)

CTK JavaScript lets you compile source, inspect the instructions and execute them in a JavaScript host.
For browser applications, start with the example below. It uses the same source compiler and interpreter as the
PatchOS workstation. The host supplies React and other application objects. CTK compiles JavaScript after
the host has transformed JSX.

```text
JavaScript source -> Acorn -> scopes -> bytecode
                                           |
                                 verify and translate
                                           |
                                      ign blocks
                                           |
                                      HostRuntime
```

The compiler reports unsupported functions in `refused`. Translation reports functions that could not be
lowered in `skipped`. Inspect both before mounting a component. The [roadmap](ROADMAP.md) links the language
designs to their [host execution cases](test/language.test.ts).

## From source to a running module

The [source compiler](src/front/generate.ts) and [V8 importer](src/import-program.ts) both produce
[Program](src/program.ts). A function has an address for links within a program, a unique local id for the
IR, and a key derived from its name and bytecode for profiling. A repeated key gets a suffix in source
order. Only the importer needs to reconstruct this order from source positions.

The generator owns the register allocator, suspension sites and recursive dispatch. The handlers take
typed subsets of this state. To trace a return inside a loop, start at [iteration](src/front/iteration.ts),
follow the deferred completion through [control](src/front/control.ts), and inspect the call to
[closeIterator](src/front/iterator.ts). Destructuring and spread reuse the iterator operations.
[Bindings](src/front/bindings.ts) own lexical checks and context transfers. [Operators](src/front/operators.ts),
[aggregate literals](src/front/aggregates.ts) and [assignment](src/front/assignment.ts) handle evaluation order.

[compileModules](src/modules.ts) produces [portable records](src/module-package.ts). Each
[ModuleSession](src/module-session.ts) instantiates a fresh set of cells and namespaces from those records.
Use the same session when imports should share initialization effects. A module package can cross a worker
boundary without carrying the host's globals or executing the source.

## Execution paths

The engine accepts JavaScript source through its [Acorn frontend](src/front/generate.ts) (CTK-JS-019).
It can also import bytecode listings printed by Node. Both paths produce a [program](src/program.ts) of
functions with instructions, constants and positions. The [translator](src/translate.ts) turns each function into
`ign`, a control-flow graph whose operations describe JavaScript behavior.

- **Host execution.** [HostRuntime](src/runtime.ts) interprets ign with the host's objects, closures and built-ins.
  The application path supports async functions, modules, classes, generators, async iteration and tagged
  templates. Remaining limits include `with`, direct `eval` and BigInt literals.
- **Function compilation.** Eligible functions can lower through typed JavaScript IR and Mid. CTK-JS-002
  provides both checked int32 specialization and a generic path using tagged values and runtime built-ins.
- **Whole programs.** CTK-JS-003 compiles the program, its runtime and a heap image into one WASI command
  that can run on Mid's interpreter, WebAssembly or a native target.
  The standalone runtime provides `setTimeout(fn)` and `setTimeout(fn, 0, ...args)` for deferred work.
  It drains callbacks in insertion order after main returns. `clearTimeout(handle)` cancels a pending callback.
  Positive delays require a host clock scheduler and are unsupported in this runtime.
  Source classes with ordinary public methods, identifier keys and no superclass can compile natively.
  Fields, accessors, computed keys, private state, super references and resumable methods require the host path.
  The standalone compiler uses a bounded [BigInt subset](runtime/bigint.rtq) for its image and Mid constants.
  It supports integral numbers and strings with magnitude through 2^64 − 1, negation, same-type comparisons,
  signed and unsigned narrowing through 64 bits, decimal conversion and [DataView transfers](runtime/buffers.rtq).
  General BigInt arithmetic and literal syntax remain unsupported.

## Following a guarded operation

Start in `src/whole/plan.ts`. Untyped translation records refusals before number inference. A profile can add guarded assumptions or widened loop entries. Inlining, virtualization, access splitting, load elimination and retyping run in that order on the resulting TJS. Each mutation is a named `tk.stage` whose target is the TJS module.

A guard before an operation saves the values required to perform it. A guard after a call also saves the result, then resumes at the following operation. See `src/whole/resumes.ts` for the block parameters and `src/tjs-flow.ts` for the two reachability relations. Use ordinary edges for dominance and include bailout destinations when copying a callee.

`src/whole/link.ts` assembles a complete program. `src/whole/stream.ts` declares every closure first and emits one unprofiled function at a time. Both call the same body lowering and use `runtimeImage()` for the JS runtime. A custom image takes its provider map in `new Image(providers)`. There is no process-wide registration step.

## Browser bundles

The private workspace entry `@go-go-golems/ctk-js/browser` exposes the source compiler, bytecode inspection and
the ign host runtime. Bundle it with the `ctk-source` condition. The root entry also loads Node capture and native
tools. Both paths compute synchronous function keys from the same SHA-256 digest of the bytecode.

```ts
import { compileSource, translate, HostRuntime } from '@go-go-golems/ctk-js/browser';

const { program, refused } = compileSource('function twice(x) { return x + x } return twice(21)');
if (refused.length) throw refused[0].error;
const { module, skipped } = translate(program);
if (skipped.length) throw skipped[0].error;
new HostRuntime(module).main(); // 42
```

Use trusted code. The host runtime runs with the host's JavaScript objects and is not a sandbox.

For a fixed-input native build, `translate(program, ids)` accepts a set of function IDs including `main`.
One source of IDs is `new Set(host.calls.keys())` after running the same workload through HostRuntime.
Omitted declarations retain their names and parameter counts. An unexpected call to one stops the native
executable. Use the default `translate(program)` to translate every body for a general input.

### A browser package

Use `compileModules(entry, sources)` for a closed map of JavaScript files. The result contains the file records
and a single program with file-qualified functions. It can cross a worker boundary by structured cloning.
Compiled hosts can call `prepareModules(pkg)` once per verified package and retain the file records and root IDs privately.
For each instance construct a new `HostRuntime(code, globals)` with a `HostCode` dispatcher, then
`new ModuleSession({ plan, runtime }, { libraries })`. Install dispatch before constructing the session since linking
immediately resumes each module root to get its export cells. The function lookup supplies declared arity and name,
strict, argv and resume metadata. Only immutable declarations are reusable across sessions.

Construct a fresh `ModuleSession` per application instance. Linking checks imports and creates live bindings.
Calling `run()` evaluates the entry and its static dependencies and returns its namespace.

```ts
import { compileModules, ModuleSession } from '@go-go-golems/ctk-js/browser';

const pkg = compileModules('main.js', {
  'main.js': `import {items} from './items.js'
    export async function sum() {
      let total = 0
      for await (const x of items()) total += x
      return total
    }`,
  'items.js': 'export async function* items() { yield 20; yield 22 }',
});
const session = new ModuleSession(pkg);
session.runtime.onAsync = event => console.log(event.fn, event.id, event.phase, event.offset);
const app = session.run();
console.log(await app.sum()); // 42
```

Relative paths stay inside the supplied package. Provide bare imports through
`new ModuleSession(pkg, { libraries: { react: React }, globals })`. Dynamic `import(path)` uses the same
resolution and instance table. All supplied files link at session construction. Dynamic dependencies execute
their bodies on demand. Put awaits inside functions because top-level await is outside this package format.
Use `session.runtime` for inspection. A module entry runs through `session.run()`, while `runtime.main()`
is the entry for a script compiled with `compileSource`.

The `onAsync` callback observes enter, suspend, resume and leave for resumable functions. A suspension and
its matching resume carry the byte offset of the suspend instruction. Look up that offset in the function's
`positions` map. `currentAsync()` returns the current activation during a synchronous execution step.
The callback also observes the internal generators that initialize module bindings. A leave event reflects
the body's completion before adoption of a returned promise. These APIs do not implement cancellation.

## Running the CLI

```sh
npm run js -- run      prog.js --check           # from the source by our front end, on ign; compared with node's output
npm run js -- run      prog.js --whole --engine native   # the same, compiled whole: no node needed (--check compares)
npm run js -- run      prog.js --v8 --check      # V8's own bytecode for it instead (node 22.23.5 captures it)
npm run js -- stages   prog.js --ours -o s.json  # stages of our front end's bytecode (default: V8's, for trace-repl)
```

A `.js` file goes through our front end unless `--v8` is given; a `.listing` is node's, imported. `--check` compares
with node's output: the capture's, else the `.stdout` beside the program, else a run of node 22.23.5.

For compiled programs, `--verify-heap` checks the heap before and after each collection. `TK_CHECKS=1` enables
verification by default. Use `--gc-interval N` to force a collection every N allocations. Either diagnostic mode
fills the old space with `0xF1` after a move to expose stale references. Ordinary collections skip this fill.

```sh
npm run js -- bytecode corpus/sum.listing sum   # the bytecode as imported from node's listing
npm run js -- ir       corpus/sum.listing sum   # ign: the bytecode as SSA, one op per operation
npm run js -- run      corpus/sum.listing --check   # interpreted with the host's values; compared with node's output
npm run js -- run      corpus/fib.listing --compiled --stats   # compiled code first (--engine wasm|native|mid)
npm run js -- run      corpus/trycatch.listing --whole --engine native --check --stats   # the whole program compiled
npm run js -- coverage corpus/doubles.listing      # which functions compile under which policy, and why others do not
npm run js -- tjs      corpus/sum.listing sum   # tjs: the integer functions typed, after check elimination (--raw: before)
npm run js -- tjs      corpus/sum.listing --generic   # the generic versions: generic ops on tagged values
npm run js -- mid      corpus/sum.listing sum   # sum's versions in the program's module (-O: after mid's optimizer)
npm run js -- trace    corpus/sum.listing sum i32.add   # a mid value back through tjs and ign to its bytecode
npm run js -- asm      corpus/sum.listing sum   # its assembler text for this machine
npm run js -- call     corpus/gcd.listing gcd 48.5 18   # one call on every engine: ign, mid, Wasm, native
npm run js -- wasm     corpus/sum.listing -o sum.wasm
npm run js -- stages   test/fixtures/trace-repl/mandel-900.js -o m.json   # every function after each compiler step, for trace-repl
npm run js -- rtq check                          # check the runtime's rtq sources (runtime/), or the files given
npm run js -- rtq mid --fn NumberAdd -O          # a builtin compiled from rtq to mid (--tagging i32|i64)
npm run js -- profile  corpus/profiles.listing -o p.json   # a training run on ign, recorded: ctk-js-profile/1
npm run js -- profile  show p.json                # a profile as text (merge A.json B.json -o C.json: runs merged)
npm run js -- run      corpus/profiles.listing --whole --profile p.json --stats   # compiled with a profile
npm run js -- tjs      corpus/profiles.listing --whole --profile p.json   # the guards and generic regions it makes
npm run js -- profile  wrong p.json smi -o q.json  # a deliberately wrong profile (smi, heapnumber, seed:N)
npm run js -- run      corpus/profiles.listing --whole --profile p.json --bail all   # every guard failing (or a seed)
npm run js -- run      corpus/profiles.listing --whole --profile p.json --count-bailouts -o p2.json   # failed guards fed back
```

| Stage | File | What it does |
|---|---|---|
| front end | `src/front/scopes.ts`, `generate.ts`, `assembler.ts` | source to V8 12.4's bytecode (CTK-JS-019): acorn's tree, scopes (hoisting, TDZ, captured bindings in context slots), a generator after V8's BytecodeGenerator (registers, feedback slots, constant pools, handler tables, try/finally's deferred commands, the iteration protocol), an assembler that lays out jump widths and decodes what it encoded; a `Program` like an imported one |
| capture | `src/capture.ts`, `src/driver.cjs` | runs a program under node with `--print-bytecode`; keeps V8's text and the program's output |
| listing | `src/listing.ts` | V8's text to one record per function: instructions as bytes and text, constants, handlers |
| decode | `src/bytecodes.ts`, `src/decode.ts` | bytes to bytecodes and operands, and back to V8's text (the importer's own check) |
| program | `src/program.ts`, `src/import-program.ts` | the program's functions among everything node compiled, linked through constant pools |
| source | `src/source.ts` | what the listing does not print, recovered from the program's source (acorn): object and array literals' boilerplates, non-integral numbers, two-byte and long strings; refused when not exactly one candidate fits |
| ign | `src/ir.ts`, `src/translate.ts` | the bytecode as SSA on blocks with parameters; every op has an eval over host values |
| run | `src/runtime.ts` | the host runtime: globals, contexts, closures and calls for the interpreter |
| tjs | `src/tjs.ts`, `src/speculate.ts` | typed JavaScript under two policies: int32 ops and checked ops that deoptimize where JavaScript leaves int32; and generic ops on tagged values (speculate nothing) for every function of the number world |
| checks | `src/checks.ts` | removes the checks that the facts of dominating branches make impossible |
| mid | `src/lower.ts` | tjs to mid: each op a fixed sequence of mid ops, each failed check a trap, each generic op a call of its builtin; one module per program with the builtins, the heap's fixed objects and the program's constants |
| boundary | `src/boundary.ts` | the entry the interpreter calls a generic version through: values cross as (kind, double) pairs |
| profile | `src/profile.ts`, `src/profile-recorder.ts`, `src/profile-faults.ts` | training-run profiles (CTK-JS-014; CTK-JS-012 design-doc/01 §4): the ign interpreter, given a `ProfileRecorder`, records per feedback slot the kinds of operands and results, call targets by function key, receivers as map paths, holders, keyed accesses' holes and bounds, and per function its calls and back edges; the format `ctk-js-profile/1` (function keys: name and the SHA-256 of the bytecode, `program.ts`), reading, merging runs, and matching a profile with a program's functions for `compileWhole(module, { profile })` |
| speculation | `src/narrow.ts`, `src/numbers.ts`, `src/whole/plan.ts`, `src/whole/build.ts`, `src/whole/resumes.ts` | guarded code from a profile (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9): what a profile narrows (a value of the static types' `number` or `any` the training run saw only as Smis or numbers; a call that always called one function of the program), each narrowed value guarded where it is defined, a failed guard a jump to a resume block that goes on in the function's cold generic region (the static types' code); failed guards counted and fed back into the profile (S7) |
| retype | `src/retype.ts` | retyping after inlining (CTK-JS-018 R5): local rules over a function's tjs once its hot calls are inlined — an untag of a boxed double a checked conversion, a checked or truncated double sum of two int32s an int32 add (checked for overflow, or wrapping), a box of an int32 made as a double an int32 box — and values only bailout states use (a box, double arithmetic, a conversion) recomputed in the resume blocks |
| tier | `src/tier.ts` | the program's module on an engine (WebAssembly in this process, native code, mid's interpreter), for the interpreter to call first: the int32 version, then the generic one |
| property access | `src/layout.ts`, `src/access.ts`, `src/maps.ts` | named property access as TurboFan does it (CTK-JS-018 design-doc/01): from the profile's map paths, where each field lives without running anything (`layout.ts`: in-object slots by how the object was made, Double or Tagged representation, `G.call(this, …)` constructors); the translation's plan per site, which `access.ts` splits into a map check against the function's map cells (filled and validated at run time by `FillMapCell` against the claims the code relies on) and field loads and stores at constant offsets, or a map dispatch with an arm per map; `maps.ts` removes the checks and loads that repeat what is known (load elimination, loops included), moves loop-invariant checks and loads to a loop-entry state, and folds receiver conversions and callee tests; method calls dispatched on the receiver's map call each map's method directly. In the speculative region nothing runs JavaScript outside a known call: a miss, an unseen map or a slow path bails out for the rest of the invocation |
| whole | `src/whole/link.ts`, `src/whole/stream.ts`, `src/whole/lower.ts`, `src/ic/`, `src/engines.ts`, `src/prune.ts` | a whole program: ign to tjs (every function, the uniform calling convention), the runtime, the image and the function table in one module with `_start`; the built-in functions the program cannot reach by a key it names left out of the table, and with them the runtime code only they call (`keepBuiltins` keeps them); run as a WASI command on apps/wasm's runners, mid's optimizer once per program for every engine |
| image | `src/image.ts`, `src/builtins.ts`, `src/numtables.ts`, `src/math.ts`, `src/mathtables.ts` | the heap image a whole program starts with: internalized strings and the string table, the built-in objects (global object, console, prototypes, constructors, `Math`), shared function infos, the number conversions' and `Math`'s tables |
| native | `@go-go-golems/ctk-run/instance` | mid as a shared object of this machine, run by the native host in a process that lives as long as the instance |
| rtq library | `src/rtq/heap.ts`, `lib.ts`, `number.ts` | the runtime's object model (Smis, HeapNumbers, Oddballs; a tagged value is an i64 with 32-bit Smis) and mid builders for it; the Number builtins built by hand |
| rtq compiler | `src/rtq/ast.ts`, `syntax.ts`, `types.ts`, `check.ts`, `externs.ts`, `lower.ts` | the runtime language (step 4, phase 2): parser, checker, and lowering to the library; `runtime/*.rtq` is the runtime in it: `base.rtq` (the classes), `number.rtq`, `generic.rtq` (the generic operations), `strings.rtq`, `conversions.rtq` (number↔string, pow), `math.rtq` (`Math`: V8 12.4's fdlibm, its Torque functions and Math.random), `maps.rtq` (maps, descriptors, transitions, fast properties), `objects.rtq` (property lookup along the chain, accessors, globals, errors), `elements.rtq` (elements and arrays), `keys.rtq` (key order, for-in, rest and arguments), `values.rtq` (calls, construct, ToObject, ToPrimitive, ToString), `objectlib.rtq` and `arrays.rtq` (`Object.*`, `Array.prototype.*`), `iterate.rtq` (the iteration protocol: @@iterator, array and string iteration, spread, Array.from), `inspect.rtq` (node's `util.inspect`), `date.rtq`, `builtins.rtq` and `strmethods.rtq` (the built-in functions, console.log), `js.rtq` (what compiled code calls), `gc.rtq` (the collector and the heap verifier), `regexp.rtq` (the regular-expression engine: parser, compiler, backtracking matcher), `regexp-object.rtq` (RegExp objects on the engine: the constructor, the literal, exec and test), `regexp-methods.rtq` (the String methods with regular expressions: match, matchAll, replace, replaceAll, search, split, and RegExp.prototype's `@@match` … `@@split`), `symbols.rtq` (Symbol, the registry, the well-known symbols), `collections.rtq` (Map and Set: ordered hash tables, their iterators), `json.rtq` (JSON.parse and JSON.stringify with V8's messages), `uri.rtq` (encodeURI, decodeURI and their Component forms), `case.rtq` (the case mapping, generated from node 22.23.5 by `tools/gen-case-table.mjs`: toUpperCase, toLowerCase and the regular expressions' Canonicalize) |

The bytecode table is that of V8 12.4.254.21, which node v22.23.5 contains. A capture (`npm run corpus`, the commands
above on a `.js` file, the ladder, a few tests) needs that node: the running one when it is that version, else
`$CTK_JS_NODE`, the third-party directory's (`$CTK_THIRD_PARTY`, else `_third_party` beside the repository) or
`~/.cache/ctk-js`'s. `npm run node22` installs it into the third-party directory (pinned sha256s, `tools/node22.json`).
Everything else reads the listings kept in `corpus/` and runs on any node from 22.18.

**The package ladder** (`ladder/`): pinned npm packages (`ladder/manifest.json`, sha256 of each tarball), each rung a
driver (`ladder/drivers/<rung>.js`) bundled with its packages by esbuild, captured under node 22 and run on ign's
interpreter; a rung runs when the interpreter prints what node printed. `npm run ladder [rung…]` downloads the packages
into the third-party directory (never into the repository) and prints, per rung, whether it runs and the functions
translated, and the program compiled whole on each engine (columns `mid`, `wasm`, `native`), or the ops that keep it
from compiling. The rungs, in order: ms, fast-deep-equal, cookie, semver, picomatch, acorn, React's `renderToString`.
The gate runs it as the suite `ladder/js` on every `test` (and later events) of a change that reaches apps/js.

**The front end's checks** (CTK-JS-019): `tools/front-check.ts` compiles the corpus from source and runs each program
on ign and compiled whole on native code against node's output (gate suite `front/js`); the ladder's columns `front`
and `front-native` do the same for its rungs. **test262** (`tools/test262.ts`): `fetch` gets test262's harness and
`test/language` at a pinned commit (`tools/test262-pin.ts`: a shallow sparse git fetch checked by a SHA-256 over the
files, into the third-party directory; never vendored); a run prints pass counts per directory and the reasons of the
failures, on ign and native (`--engines`, `--jobs N`, directories or files as arguments). The gate runs it as
`test262/js`, a baseline: failures are allowed, the counts must not fall.

**trace-repl** (`docs/trace-repl.md`, CTK-JS-TRACE-REPL): `stages` records what each step of the whole-program compiler
made of every function, every op keyed by its bytecode instruction, in the `ctk-stages/1` file that trace-repl reads beside
V8's own records of the same program: its feedback, TurboFan's graph and its deopts, instruction by instruction.

**The benchmark set** (`bench/`, CTK-JS-008): JavaScript kernels that compile whole, each printing a checksum, timed
against node 22.23.5 at V8's tiers by tools/bench-js (its README says how).

`corpus/<name>.js` is a program, `<name>.listing` the listing of its own functions and `<name>.stdout` what node
printed for it; `npm run corpus` makes the last two again.

## Comparing optimization settings

Create one `jsCompilation` per editor or experiment. Give it a source and a function that translates the supported input into an Ign module. This example executes the input to collect a profile. Use trusted code for that step.

```js
import { compileSource, translate, jsCompilation } from '@go-go-golems/ctk-js'

const graph = jsCompilation(source, s => translate(compileSource(s).program).module)
graph.set('training', 'record')
const first = graph.get('optimized')
const second = graph.set('settings', { maxCallee: 0 }).get('optimized')
console.log(graph.runs('profile'), graph.runs('specialized'), graph.runs('optimized'))
// 1 1 2
const { ir, shell } = graph.get('linked')
const editable = ir.clone()
```

`training` also accepts a recorded profile or `undefined`. `settings` takes `maxCallee` in bytecode bytes and `eliminateLoads` as a boolean. Its defaults are the same as `compileWhole`. Reads return graph-owned artifacts. Clone Mid before an optimizer or backend edits it. A fresh `compileWhole` remains the lower-memory choice for a single target because it runs the same passes in place.

## Choose Mid optimization after JS lowering

`compileProgram(module, { midPlan })` and `runWhole(program, engine, { midPlan })` take the same [Mid plan](../../packages/mid/README.md#edit-the-optimizer). Choose `mid.baseline` to skip optional Mid passes, `mid.standard` for the default, or supply a builder such as `mid.standard.derive('loops').use(p => p.steps().get('function/after-licm/gvn').disable())`. The JS compiler's `optimize` Boolean has been removed. The CLI still selects `mid.standard` for `-O` where that option is available.

`prepareWhole(program, strategy)` caches the standard result for reuse across engines. A custom builder is editable and may have observation callbacks, so a custom request always starts from a fresh clone. The baseline and cached results are borrowed. Clone the IR before applying a mutating target. These decisions do not affect JS training or TJS speculation.
