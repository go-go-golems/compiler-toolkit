# Compiler Toolkit

Build a compiler in TypeScript or JavaScript. Define the operations of an intermediate representation (IR), give them executable semantics, then run the same function before and after an optimization. A value's trace shows which rule produced it and where it came from in the source.

[**Toolkit tutorial**](packages/toolkit/README.md#quick-start) · [Manual](packages/toolkit/docs/guide.md) · [API reference](packages/toolkit/docs/guide.md#19-reference) · [Compilers](apps/README.md) · [Workbench](apps/workbench/README.md) · [Operating systems](os/README.md) · [Logic engines](logic/README.md) · [Contributing](CONTRIBUTING.md)

## Try it

**In your own project**, install [`@go-go-golems/compiler-toolkit`](packages/toolkit/README.md#install) with `npm install @go-go-golems/compiler-toolkit`. It ships as ES modules with TypeScript declarations and has no runtime dependencies. See the [version notes](packages/toolkit/README.md#status) for API changes in this checkout.

**From a checkout**, use Node.js 22.18 or newer and run these commands at the repository root. After installation, run a [Scheme macro](apps/scheme/examples/03-hygiene.scm). The final command shows the resolved bindings that keep the macro's temporary variable separate from the caller's.

```sh
npm ci
npm run -s scheme -w apps/scheme -- examples/03-hygiene.scm
npm run -s scheme -w apps/scheme -- examples/03-hygiene.scm core
```

The program prints **42**. [Follow it into Mid and WebAssembly](apps/scheme/README.md#start-with-a-small-example), or [try another compiler](apps/README.md).

## Write an optimization pipeline

Save this as `demo.mjs`. Run `node demo.mjs` with the installed library, or `node --conditions=ctk-source demo.mjs` at the root of this checkout to use the workspace sources.

```js
import { tk } from '@go-go-golems/compiler-toolkit';

const Calc = tk.ir('calc')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });

const mod = Calc.module();
mod.fn('answer', [], b => b.ret(b.add(b.const(40), b.const(2))));

mod.print();
mod.apply(tk.seq(tk.std.fold, tk.std.dce)).print();
console.log(mod.run('answer', [])); // 42
```

The first listing has two constants and an addition. Constant folding evaluates the addition using the `eval` you supplied. Dead code elimination removes the two unused operands. The second listing returns a single constant. Try [writing a rewrite rule and tracing its result](packages/toolkit/README.md#quick-start).

## Inspect a compiler in the browser

```sh
npm run build -w apps/workbench -- --languages
```

Open `apps/workbench/dist/workbench-languages.html` directly. Choose **Halide · image schedules** and open **Layout → Lab**. In **Experiment**, select **Loop plan**, then open **Graph**. The loop plan can feed a serial filter or a compiler targeting WebAssembly. In this capture, only the plan was requested. Both downstream stages still say **unrun**.

[![Workbench showing the Halide filter source, one loop planning pass and two unrun outputs in the stage graph](apps/workbench/docs/halide-graph.png)](apps/workbench/README.md#language-laboratory)

[Compare two optimization runs](apps/workbench/README.md#compare-two-js-optimization-runs) · [Follow JavaScript to assembly](apps/workbench/README.md#follow-a-value-from-js-to-assembly) · [Explore the five language projects](apps/workbench/README.md#language-laboratory)

## Choose a compiler design

| If you want to… | Start here | Follow the implementation |
| --- | --- | --- |
| Compile a clocked circuit | [Extract shared gates and remove unused registers](packages/toolkit/README.md#which-gates-and-writes-survive) | [Lower a four-bit counter to wires and check its outputs](packages/toolkit/docs/circuits.md) |
| Define a language with its own execution model | [Regular languages](apps/automata/README.md) | Token expressions → automata → a recognizer |
| Experiment with competing optimizations | [Equality saturation](apps/egraph/README.md) | Compare rewrite orders and extract a low-cost expression |
| Reuse machine targets | [C](apps/c/README.md) or [WebAssembly](apps/wasm/README.md) | Frontend → [Mid](packages/mid/README.md) → [backend](packages/backend/README.md) → [runtime](packages/run/README.md) |
| Compile live functions across a managed runtime | [Common Lisp](apps/common-lisp/README.md#selecting-a-second-backend) | Verified bytecode → control flow and activation maps → resumable Mid → native code |
| Build a specialized target | [Yul and the EVM](apps/evm/README.md) | Yul → a 256-bit IR → stack instructions → bytecode |
| Specialize polymorphic code | [Hindley–Milner](apps/hm/README.md) | Inference → checked Core → instances → closure bytecode |
| Maintain recursive queries | [Datalog](apps/datalog/README.md) | Dependency components → indexed joins → incremental updates |
| Stop a compiled program while it waits | [SQL with slow functions](apps/ask/README.md) | A plan that asks late → one row, cut at every question → Mid → WebAssembly that can be saved |
| Put a compiler inside a system that has its own bytecode | [SQLite](apps/sqlite/README.md) | Rules or SQLite's own plan → cursors and blocks → bytecode, or WebAssembly made while a statement runs |
| Compile ordered patterns | [Pattern matching](apps/match/README.md) | Checked matrix → coverage witnesses and decision graphs |
| Generate numerical code for audio and shaders | [Circuits](apps/circuit/README.md) | A netlist → values placed by how often they change → WebAssembly, SIMD, GLSL and WGSL |
| Measure which passes do useful work | [Optimization studies](packages/toolkit/docs/optimization-studies.md) | Run a baseline, edit one pass occurrence and compare the results |

Mid is one IR built with the toolkit. A compiler can use it for shared targets, keep a domain-specific IR throughout, or expose both routes in a [stage graph](packages/toolkit/docs/guide.md#15-the-stage-graph).

## Repository map

- [`packages/`](packages/README.md) contains the published toolkit and private libraries for compilation, execution and inspection.
- [`apps/`](apps/README.md) contains the compilers, experiments and offline Workbench pages.
- [`tools/`](tools/README.md) explains how to select checks with Gate and measure performance on the shared hosts.
- [`ttmp/`](ttmp/) holds dated engineering tickets, design notes, reproduction scripts and diaries.

For a change to the repository, start with [Contributing](CONTRIBUTING.md) and the [JavaScript API design guide](packages/toolkit/docs/api-design.md).

[MIT license](LICENSE)
