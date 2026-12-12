# trace-repl for apps/js: what V8 did with each instruction, beside what we did

apps/js compiles the bytecode V8 generates. That makes V8 more than a reference for the output of a program: it is a
reference for every instruction of it. For each bytecode instruction, V8 records what types it saw (its feedback),
what its optimizing compiler TurboFan made of it, and when that speculation failed. trace-repl
(github.com/go-go-golems/trace-repl) records those facts in a capture and answers questions about them in a persistent
JavaScript session. With apps/js's `stages` command, the same capture also holds what apps/js made of every function at
every step of its whole-program compiler, keyed by the same instructions. One query then puts, instruction by
instruction, V8's feedback, TurboFan's operation and our ops side by side.

This document is for apps/js developers. It explains the key that makes the join work, how to set up a capture, what
the `stages` command writes, and six recipes for questions that come up in apps/js work: what to implement next, what
one instruction becomes in our pipeline, where mid grows a function, what changed between two revisions of apps/js,
why a function is refused, and what TurboFan did at the same place. trace-repl's own help pages are the reference for
the query language and for V8's records; this document points to them where they say more.

The outputs below come from one session on a capture made on 2026-12-09 with trace-repl at 4a0b29c and node 22.23.5.
`mandel.after` is apps/js at 0e28cf3 (branch `ctk-js-trace-repl/stages`, CTK-JS-TRACE-REPL), `mandel.before` the same
work before its rebase onto main at c2ead36. trace-repl's tests check the work list and the one-instruction outputs on
its own fixtures, where they are the same.

## 1. One key for one instruction

Every record about a JavaScript function that V8 writes names it by an address, and addresses differ from run to
run. apps/js has its own ids (`main`, `point`). Neither can join the two. The key both tools share is computed from
content: a function's **key** is its name, `#`, and the first 12 hex digits of the SHA-256 of its bytecode
(`point#55160ecf8fad`), with `.1`, `.2` added in source order when the same name and bytecode repeat. A **site key**
adds the instruction's offset: `point#55160ecf8fad@21` is `Mul r1, [3]`, `zi * zi` in the Mandelbrot kernel.

apps/js computes the key in `src/program.ts` (`BytecodeFunction.key`) from the bytes the listing prints for each
instruction; trace-repl's v8 domain computes it from the same listing. Because the digest covers the bytecode, a key
can only match the same function compiled by the same V8 from the same source. Two different programs never share a
key, so a join between them finds nothing rather than pairing different instructions.

## 2. Setting up

trace-repl is a Go binary; it needs nothing else to read a capture:

```sh
go install github.com/go-go-golems/trace-repl/cmd/trace-repl@latest
```

A capture runs the program twice: once under node 22.23.5 with V8's tracing flags (the `v8` variant), and once through
apps/js's `stages` command (the `ctk` variant, added with `--into`). trace-repl looks for node 22.23.5 at `--node`, then
at `~/.cache/ctk-js/node-v22.23.5-linux-<arch>/bin/node`, then on `PATH`; if `npm run node22` installed it into the
third-party directory, pass that path with `--node`. `--ctk-js` names an apps/js directory: trace-repl runs
`node --conditions=ctk-source <apps/js>/src/cli.ts stages <program> -o stages.json` there with the node on `PATH`
(`--ctk-node` to choose another; any node apps/js runs on), and records the checkout's git revision.

```sh
cd apps/js/test/fixtures/trace-repl
trace-repl capture mandel-900.js --variant mandel --keep program -o /tmp/mandel
trace-repl capture mandel-900.js --domain ctk --ctk-js ~/code/compiler-toolkit/apps/js --variant mandel.after --into /tmp/mandel
trace-repl serve --archive /tmp/mandel --addr 127.0.0.1:3799 &
sid=$(trace-repl open --addr 127.0.0.1:3799)
trace-repl eval --addr 127.0.0.1:3799 --session "$sid" --code 'a.variants().map(v => v.variant + " (" + v.domain + ")")'
```

```json
{"ok":true,"value":["mandel (v8)","mandel.after (ctk)","mandel.before (ctk)","refused (v8)","refused.ctk (ctk)"]}
```

The session used for this document holds five variants: `mandel` under V8, the same program compiled by two
revisions of apps/js, and `refused.js` (chapter 9) under both. A cell is any JavaScript; its last value comes back as
JSON, and the names it declares stay defined for the next cell. `trace-repl help trace-repl-user-guide` explains
sessions, plans (`q.run` evaluates them) and the query grammar; the cells below show only each `value`.

## 3. What the `stages` command records

`npm run js -- stages <program.js> [function…] -o FILE` compiles the program as `run --whole` does and records each
function after every step. It compiles V8's own bytecode for the program (node captures it), since trace-repl joins
the records with V8's by the digest of the bytecode; `--ours` records what apps/js's own front end (CTK-JS-019)
generated instead, whose functions have their own digests:

```sh
npm run js -- stages test/fixtures/trace-repl/mandel-900.js -o /tmp/mandel.stages.json
# 3 functions (3 compiled), stages: ign 3, tjs 3, mid 12; 0 refused; written to /tmp/mandel.stages.json
```

The file's format is `ctk-stages/1` (`src/stages.ts` documents every field; CTK-JS-TRACE-REPL's design doc explains
the choices). It holds the program's text digest and the listing's, and three lists:

- **functions**: each function's key, apps/js's id, its name, whether it is the top level, whether the whole-program
  compiler compiled it, and its instructions (offset and text). For `point`:
  `{"key": "point#55160ecf8fad", "id": "point", "name": "point", "top": false, "compiled": true, "instructions": [{"offset": 13, "text": "Ldar r0"}, {"offset": 15, "text": "Mul r0, [2]"}, …]}`.
- **stages**: one per function per step, in order, with every op. Track `ign` has `translate`; `tjs` has
  `speculate-whole` (with a profile, after property access is split: a named access the layout model placed is
  `check_maps` and `load_field` / `store_field` / `store_transition` / `cell_constant`, or a `map_dispatch` with an arm
  per map, and `named_load` / `named_store` remain only where it could not; CTK-JS-018, README's "property access");
  `mid` has `lower` (the function lowered from tjs, with its root stack) and then each of mid's
  passes that changed it (`point` has `inline`, `simplify` and `gvn`).
- **events**: one `refused` event per function the whole-program compiler does not compile, at the instruction it
  stopped at.

An op carries its position, its result (`ref`), its op name, block, arguments, attributes, the label the IR prints,
and its **site**. Here is `zi * zi` in `ign`, and the call it becomes in `mid`'s `lower`:

```json
{"id": 13, "ref": "%14", "op": "mul", "block": "b13", "args": ["%13", "%13"], "attrs": {"slot": 3}, "label": "%14 = mul %13, %13, slot=3", "site": "point#55160ecf8fad@21"}
{"id": 102, "ref": "%39", "op": "call", "block": "ok2", "args": ["%93", "%93"], "attrs": {"func": 129, "ty": "i64"}, "label": "%39 = call GenericMultiply(%93, %93)", "site": "point#55160ecf8fad@21"}
```

How does an op in mid know its instruction? Every ign value records its bytecode location (`loc`: the function, the
offset and the instruction's text). Lowering copies it, and a pass that rewrites a value names the value it came from
(`Builder.origin`, which `packages/mid/src/opt/inline.ts` and `gcroots.ts` call for the values they copy or create).
`src/stages.ts` finds an op's site by walking back through those origins, breadth first, to the first value with a
location. Three consequences matter when reading the numbers:

- A runtime builtin inlined at a call is charged to the instruction of the call: after `inline`, `GenericAdd`'s
  body counts as ops of the `Add` that called it.
- The root stack's stores before a call and its reloads after it are charged to the call's instruction too. In
  `lower`, offset 21 has six stores, the call, six reloads, and a test of the result that branches to `propagate()`.
- An op with no instruction behind it (the function's prologue, a block's jump) has `site: null`.

With a function list (`stages prog.js run`), the file holds those functions' stages and refusals, and lists every
other function a recorded site names, so that no site points at a function the file does not describe.

## 4. A first look

The ctk variant names the program it compiled and the variants of the same program text, the precondition of a
join:

```js
const before = a.variant("mandel.before"), after = a.variant("mandel.after"), v8 = a.variant("mandel")
after.describe()
```

```json
{"compiled": 3, "domain": "ctk", "events": {"refused": 0}, "functions": 3, "producer": "compiler-toolkit apps/js",
 "program": "mandel-900.js", "programSHA256": "f00289a0780773ff663eae1e458279935cd5e6545ba4d3129cb275158581631f", "sameProgram": ["mandel", "mandel.before"],
 "stages": {"ign": 3, "mid": 12, "tjs": 3},
 "tools": {"compiler-toolkit": "0e28cf34d638d9965757e89a59343f4bec2cc7bc", "node": "v24.18.0", "v8": "12.4.254.21"},
 "v8": "12.4.254.21", "variant": "mandel.after"}
```

Both domains give each function the same key:

```js
after.functions().map(n => ({ name: n, ctk: after.function(n).id, v8: v8.function(n).id }))
```

```json
[{"name": "(top)", "ctk": "#496eb512800b", "v8": "#496eb512800b"},
 {"name": "point", "ctk": "point#55160ecf8fad", "v8": "point#55160ecf8fad"},
 {"name": "run", "ctk": "run#59edf467919f", "v8": "run#59edf467919f"}]
```

## 5. Recipe: the work list

What does V8 know about each instruction of `point` that apps/js does not use yet? The work list joins `point`'s sites
with TurboFan's float operations in its last graph and with apps/js's calls after `lower`. trace-repl ships it as
`examples/ctk/02-worklist.js`:

```sh
trace-repl eval --addr 127.0.0.1:3799 --session "$sid" --arg variant='"mandel.after"' < examples/ctk/02-worklist.js
```

```json
[{"offset": 8, "text": "TestLessThan r2, [0]", "feedback": "CompareOp:SignedSmall", "turbofan": [], "ours": ["GenericLessThan"]},
 {"offset": 15, "text": "Mul r0, [2]", "feedback": "BinaryOp:Number", "turbofan": [], "ours": ["GenericMultiply"]},
 {"offset": 21, "text": "Mul r1, [3]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Mul #77"], "ours": ["GenericMultiply"]},
 {"offset": 24, "text": "Add r4, [1]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Add #78"], "ours": ["GenericAdd"]},
 {"offset": 30, "text": "TestLessThanOrEqual r4, [4]", "feedback": "CompareOp:Number", "turbofan": ["Float64LessThanOrEqual #41", "Float64Constant #127"], "ours": ["GenericLessThanOrEqual"]},
 {"offset": 37, "text": "Mul r0, [7]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Mul #79"], "ours": ["GenericMultiply"]},
 {"offset": 43, "text": "Mul r1, [8]", "feedback": "BinaryOp:Number", "turbofan": [], "ours": ["GenericMultiply"]},
 {"offset": 46, "text": "Sub r4, [6]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Sub #81"], "ours": ["GenericSubtract"]},
 {"offset": 52, "text": "Add r4, [5]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Add #98", "Float64Add #53", "Float64Constant #117"], "ours": ["GenericAdd"]},
 {"offset": 61, "text": "Mul r4, [10]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Add #73"], "ours": ["GenericMultiply"]},
 {"offset": 67, "text": "Mul r4, [11]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Mul #74"], "ours": ["GenericMultiply"]},
 {"offset": 73, "text": "Add r4, [9]", "feedback": "BinaryOp:Number", "turbofan": ["Float64Add #97", "Float64Add #57"], "ours": ["GenericAdd"]},
 {"offset": 82, "text": "Inc [12]", "feedback": "BinaryOp:SignedSmall", "turbofan": [], "ours": ["GenericIncrement"]}]
```

Each row is a decision for apps/js. Where the feedback said `Number` and TurboFan made a `Float64` operation, apps/js
calls a generic builtin that checks its operands' types at run time: those are the candidates for a speculated double
operation (step 9 of `src/speculate.ts` replaces its int32 assumption with the feedback each op recorded; this table
is that step's reference answer for `point`). Where TurboFan kept nothing (offsets 15 and 43), it computes a product
once that we compute twice, because its value numbering merged equal multiplies after typed lowering made them pure.
At offset 61 TurboFan turned `2 * zr` into `zr + zr`. At offsets 8 and 82, `SignedSmall` feedback became integer
operations, which the script's `Float64` filter leaves out. `trace-repl help trace-repl-v8-guide` explains each of
these TurboFan steps on the same function.

## 6. Recipe: one instruction through our pipeline

What does `zr * zr + zi * zi` (offset 24) become at each step of ours? `examples/ctk/03-one-instruction.js` counts the
ops at one site in every stage:

```json
[{"track": "ign", "stage": "translate", "ops": 1, "calls": 0, "most": ["add 1"]},
 {"track": "tjs", "stage": "speculate-whole", "ops": 1, "calls": 0, "most": ["generic_binary 1"]},
 {"track": "mid", "stage": "lower", "ops": 16, "calls": 1, "most": ["i64.store 6", "i64.load 5", "i64.const 2", "br 1"]},
 {"track": "mid", "stage": "inline", "ops": 143, "calls": 11, "most": ["i64.const 20", "br 16", "i32.const 16", "i64.store 14"]},
 {"track": "mid", "stage": "simplify", "ops": 143, "calls": 11, "most": ["i64.const 20", "br 16", "i32.const 16", "i64.store 14"]},
 {"track": "mid", "stage": "gvn", "ops": 141, "calls": 11, "most": ["i64.const 20", "br 16", "i32.const 14", "i64.store 14"]}]
```

One `add` in ign and one `generic_binary` in tjs become a call of `GenericAdd` with the root stack around it in
`lower`. `inline` copies `GenericAdd` into `point`: 143 ops, and the call is gone, but the builtin's slow paths are
calls still (`ToPrimitive`, `ToNumber`, `NumberAdd`, `ToString`, `StringAdd`). TurboFan made one `Float64Add` of the
same instruction.

## 7. Recipe: where mid grows a function

Which instructions account for mid's growth of `point`? Count the ops per site in two stages and sort by the
difference. A plan's result holds at most 200 rows unless `q.run` is given `maxRows`; `count` always says how many
there were, and `truncated` and `note` say when rows were left out, so pass `maxRows` when a cell computes over all of
them:

```js
const perSite = (f, st) => { const n = {};
  q.run(after.function(f).stages("mid").at(st).nodes().select("site.offset", "site.text"), { maxRows: 5000 }).rows
    .forEach(r => { const k = r["site.offset"] === null ? "(no site)" : r["site.offset"] + " " + r["site.text"]; n[k] = (n[k] ?? 0) + 1; });
  return n; }
const lo = perSite("point", "lower"), inl = perSite("point", "inline")
Object.keys(inl).map(k => ({ site: k, lower: lo[k] ?? 0, inline: inl[k] }))
  .sort((x, y) => (y.inline - y.lower) - (x.inline - x.lower)).slice(0, 8)
```

```json
[{"site": "8 TestLessThan r2, [0]", "lower": 20, "inline": 208},
 {"site": "30 TestLessThanOrEqual r4, [4]", "lower": 20, "inline": 208},
 {"site": "24 Add r4, [1]", "lower": 16, "inline": 143},
 {"site": "52 Add r4, [5]", "lower": 16, "inline": 143},
 {"site": "73 Add r4, [9]", "lower": 15, "inline": 142},
 {"site": "46 Sub r4, [6]", "lower": 16, "inline": 71},
 {"site": "(no site)", "lower": 43, "inline": 86},
 {"site": "0 LdaZero", "lower": 1, "inline": 1}]
```

mid's inliner copies the generic comparisons (about 190 ops each), additions (about 127) and the subtraction into
`point`, and nothing else: the six multiplies do not appear, because `GenericMultiply` stays a call. Without
`maxRows`, the same cell sees only the first 200 of the 1,122 ops after `inline` and reports that only the first
comparison grew; the result's note says so (`"showing 200 of 1122; q.run(plan, { maxRows: n }) shows more"`).

## 8. Recipe: what changed between two revisions of apps/js

A capture can hold several ctk variants of one program, one per apps/js checkout. Capture each into the same capture
under its own variant name:

```sh
trace-repl capture mandel-900.js --domain ctk --ctk-js ../before/apps/js --variant mandel.before --into /tmp/mandel
trace-repl capture mandel-900.js --domain ctk --ctk-js ../after/apps/js --variant mandel.after --into /tmp/mandel
```

Start with the stage sizes of each function:

```js
["(top)", "point", "run"].map(f => ({ fn: f,
  before: q.run(before.function(f).stages("mid").select("name", "measures.nodes")).rows.map(s => s.name + " " + s["measures.nodes"]).join(", "),
  after: q.run(after.function(f).stages("mid").select("name", "measures.nodes")).rows.map(s => s.name + " " + s["measures.nodes"]).join(", ") }))
```

```json
[{"fn": "(top)", "before": "lower 103, inline 251, simplify 195, gvn 184", "after": "lower 103, inline 254, simplify 198, gvn 187"},
 {"fn": "point", "before": "lower 267, inline 1122, simplify 1092, gvn 1064", "after": "lower 267, inline 1122, simplify 1092, gvn 1064"},
 {"fn": "run", "before": "lower 319, inline 1166, simplify 1093, gvn 1065", "after": "lower 319, inline 1166, simplify 1093, gvn 1065"}]
```

The rebase onto main changed only the top-level function, by three ops from `inline` on. `q.compare` pairs two row
lists by a field; matched on the site key, it finds the instruction:

```js
q.run(q.compare(before.function("(top)").stages("mid").at("inline").nodes(), after.function("(top)").stages("mid").at("inline").nodes())
  .matchOn("site.key").where(r => r.left.length !== r.right.length)
  .select(r => ({ key: r["site.key"], text: r.left[0].site.text, before: r.left.length, after: r.right.length }))).rows
```

```json
[{"key": "#496eb512800b@21", "text": "LdaGlobal [3], [0]", "before": 51, "after": 54}]
```

Match on `"site.key"`, not `"site"`: a site object includes its variant, so sites of two variants are never equal.
The ops of that one instruction, by kind:

```js
const opsAt = (v, at) => { const n = {}; q.run(v.function("(top)").stages("mid").at("inline").nodes({ site: at }).select("op")).rows
  .forEach(r => { n[r.op] = (n[r.op] ?? 0) + 1; }); return n; }
const b = opsAt(before, 21), c = opsAt(after, 21)
Object.keys({ ...b, ...c }).filter(k => b[k] !== c[k]).map(k => k + ": " + (b[k] ?? 0) + " → " + (c[k] ?? 0))
```

```json
["i64.const: 13 → 14", "br: 4 → 5", "i64.eq: 3 → 4"]
```

The inlined global load of `console` gained one comparison with a constant and one branch; its calls are the same.
The next step is to read that instruction's ops in both revisions (`.nodes({site: 21}).select("label")`), or the
stage's text, and find the commit on main that added the test.

## 9. Recipe: a refused function beside V8

A function the whole-program compiler refuses is a `refused` event at the instruction it stopped at. The fixture
`test/fixtures/trace-repl/refused.js` keeps one, `big`, which returns an object literal holding a BigInt:

```js
q.run(a.variant("refused.ctk").function("big").refusals().select("type", "site.key", "site.text", "reason")).rows
```

```json
[{"type": "speculate-whole", "site.key": "big#f91345f2436c@0", "site.text": "CreateObjectLiteral [0], [0], #41",
  "reason": "big@0 CreateObjectLiteral [0], [0], #41: bigint is not compiled yet (a BigInt in a literal: CTK-JS-006)"}]
```

The same key in the v8 variant shows what V8 did with that function and that instruction:

```js
const big = a.variant("refused").function("big")
({ tiers: big.describe().codes.map(c => c.kind), site: q.run(big.sites().where({ offset: 0 }).select("key", "text", "slot", "feedback")).rows })
```

```json
{"tiers": ["interpreted"], "site": [{"key": "big#f91345f2436c@0", "text": "CreateObjectLiteral [0], [0], #41", "slot": 0, "feedback": null}]}
```

`big` ran once, in the interpreter, so V8 has no compile and no feedback to compare with; for a refused function that
V8 did optimize, the same join shows TurboFan's graph at the refused instruction. A refused function has an `ign`
stage and no `tjs` or `mid` stages.

## 10. Recipe: TurboFan's view of the same instruction

Every node of TurboFan's graph carries the instruction it came from, found through V8's own origin records. For
`zi * zi`:

```js
q.run(v8.function("point").stages("turbofan").last().nodes({ site: 21 }).select("id", "op", "attrs.chain"))
```

returns node 77, a `Float64Mul`, made by typed lowering from node 38, which the graph builder made from offset 21.
`trace-repl help trace-repl-v8-guide` follows this instruction through every TurboFan phase, explains the phases, and
covers V8's inline caches, maps and deoptimizations, which apps/js's object and speculation work can be compared
against the same way.

## 11. Measure native direct calls at an instruction

On Linux x86-64, use a trace-repl build with CTK-JS-028 support. Add `--ctk-native-costs` to a
`capture --domain ctk` command. It passes `--native-costs` to `stages`. The extra step needs a C compiler,
GNU nm and Valgrind with Callgrind. It runs the compiled program and compares stdout against the
reference from Node. Use a trusted, deterministic program. For just the producer, run from apps/js:

~~~sh
npm run js -- stages corpus/forin.js --native-costs -o forin-stages.json
~~~

In a measured CTK variant named c, query one site of the React SSR example:

~~~js
const f = a.variant("c").function("getChildFormatContext")
q.run(f.native({site: 10}).select("site.key", "attrs.pc", "attrs.target", "attrs.calls", "attrs.inclusiveIr")).rows
~~~

`native(spec)` selects the nodes of the native track's callgrind stage. One row corresponds to one direct
call PC with a bytecode origin. A second copy of the same source operation can be cold. The PC is an ELF
address within the binary identified by `attrs.binary` (SHA-256). Use the site key to join different builds.
`attrs.caller` identifies the containing machine function. `attrs.calls` counts executions. `attrs.inclusiveIr`
counts instructions inside the callee and its descendants. Nested costs overlap. A missing row can mean
the call was inlined, indirect or lacked a source origin. A zero count means an emitted call never ran.

## Limits

- Only the whole-program compiler is recorded: not the tiered compiler's versions of a function, and not what the
  backends make of mid.
- A ctk variant and a v8 variant join only when they are of the same program text (`describe().sameProgram`).
- trace-repl reads V8 12.4.254.21's formats only, the V8 of node 22.23.5, which is also the bytecode apps/js imports.
- An op inlined from another JavaScript function keeps that function's instruction. mid does not inline one
  JavaScript function into another today, because calls between them are not direct; when they are, the file already
  records such ops correctly.
- `stages.json` holds every op of every stage: 1.5 MB for `mandel-900.js`.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `capture` refuses node | Its V8 is not 12.4.254.21. | Pass `--node` with node 22.23.5 (`npm run node22` installs it). |
| The ctk capture fails in apps/js | The `stages` command failed; trace-repl prints its stderr. | Run `npm run js -- stages <program> -o /tmp/x.json` in apps/js to see the error. |
| A join finds nothing | The variants are not of the same program text, or the match is on `site` objects across variants. | Check `describe().sameProgram`; match on `"site.key"`. |
| A count over a stage looks too small | `q.run` returns at most 200 rows by default. | Pass `{ maxRows: 5000 }`, or count with `.count()` in the plan. |
| `[unknownStage]` for a mid pass | The pass did not change the function, so it has no stage. | `fn.stages("mid").names()` lists the stages. |

## Further reading

- `trace-repl help trace-repl-user-guide`: sessions, plans, the grammar, statuses.
- `trace-repl help trace-repl-v8-guide`: V8's pipeline, feedback, TurboFan's phases, inline caches and deopts.
- `trace-repl help trace-repl-ctk`: the ctk domain's fields and its three example scripts.
- `ttmp/2026/12/09/CTK-JS-TRACE-REPL--…/design-doc/01-…`: the `ctk-stages/1` format and the reasons for its choices.
