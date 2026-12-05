---
Title: Diary
Ticket: CTK-002
Status: active
Topics:
    - compiler
    - typescript
    - packaging
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T17:56:56.588706389-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-05 - Entry Title

<!-- Log entry content -->

## 2026-12-05 - Entry Title

<!-- Previous log entry -->

The diary of CTK-002: the repository becomes an npm-workspaces monorepo (the toolkit in `packages/toolkit`, real
applications of it in `apps/`), and the toolkit moves to TypeScript. The applications themselves (ports of the
compiler workbench's typed, tensor and query languages) are separate tickets.

## Step 1: The request, the decisions, a survey of the toolkit and the workbench's languages

The user asked to port the compiler workbench's three languages onto the toolkit. Then, before I started, they asked
for the toolkit to become TypeScript. Next they said the ports should be full applications rather than examples, and
then they chose a monorepo for both. This step records how those decisions were reached and what the survey found.
Nothing is built yet; the baseline is 27 tests passing under node (checks off and on) and under QuickJS.

The survey sets the shape of the work. The workbench's languages are TypeScript on the workbench's own framework,
which is the protocol the toolkit was designed to drop, so porting them is rewriting them, not moving them. The
toolkit's API builds its builder methods from op names at run time, and typing that well is the main work of the
TypeScript conversion.

### Prompt Context
**User prompts (verbatim), in order:**
1. "ok, can we port the typed / tensor language / query language from the compiler-workbench as concrete examples of
   the new compiler-toolkit in like, examples/ or something? to sow ow things work / give concrete examples? would you
   put them into compiler-toolkit.git or in a separate repository"
2. "can we make the toolkit typescript, actually?"
3. "i do want full featured ports, minus the checking complexity and such. but input language and output should be
   solid, and they should be more tan examples more like \"real applications of the toolkit\""
4. Answer to my question on placement: "Monorepo in toolkit (Recommended)".
5. "different packages thoughi guess ?"

**Assistant interpretation:**
- Convert the toolkit to TypeScript.
- Restructure the repository as a monorepo: `packages/toolkit` stays the published `@go-go-golems/compiler-toolkit`;
  `apps/typed`, `apps/tensor` and `apps/query` each become their own package, private until the user names them for
  publishing.
- Then port the three languages with their full input languages and outputs, without the workbench's
  certificate/evidence machinery.

**Inferred user intent:** The toolkit should prove itself on real compilers that live and change with it, written in
the same language as the originals.
**Commit (code):** N/A (survey and setup)

### What I did
- Answered the first prompt with a recommendation (small examples in `examples/`). Prompt 3 changed the scope, so I
  asked where full applications should live. The user chose the monorepo, then confirmed that each application is its
  own package (prompt 5).
- Surveyed the workbench (`~/code/wesen/2026-11-24--compiler-workbench`, `origin/main` 49c5da5):

  | | files | lines | imports | tests |
  |---|---:|---:|---|---:|
  | `src/typed` | 79 | 27,825 | `../framework/index.js` ×34, stdlib term/lattice, `node:worker_threads` | 53 |
  | `src/tensor` | 19 | 5,721 | `../framework/index.js` ×10, stdlib affine/term/num, `node:child_process` | 33 |
  | `src/query` | 23 | 6,567 | `../framework/index.js` ×13, stdlib term/num, `graph/dpccp.js` | 21 |

  All three are TypeScript (the workbench builds with `tsc` 5.9.3). None of them imports the workbench's `toolkit/`.
  The inputs are recognizable languages: `.typed` (`function clamp(v: i32, lo: i32, hi: i32): i32 { … }`), `.tix`
  (`y[i,j] = sum(k) a[i,k] * b[k,j];`), and SQL with `CREATE TABLE`, `STATS` and `QUERY … AS SELECT …`.
- Read the whole toolkit: `src/ir.js` (1,204 lines), the fragments, rules, passes, lowering, stage graph, std, the
  three test files and the scripts.
- Baseline on `main` (9ccd622): `npm test` → `ℹ tests 27`, `ℹ pass 27`, `ℹ fail 0`, twice (checks off and on).
  `QJS_STACK=57344 QJS=…/build/qjs/qjs-run node scripts/quickjs-check.mjs` → blocks 4, examples 13, more 10,
  `failed 0` in both modes. The runner is the lab's, from a worktree:
  `2026-12-04--gb-riscv32/.claude/worktrees/agent-a1293fe412b26d593/build/qjs/qjs-run`.
- Created branch `ctk-002/typescript`, this ticket and this diary.

### Why
- **Monorepo.** Porting real compilers will need changes to the toolkit. Within one repository, a toolkit change and
  the application that needs it land in the same PR and CI builds them together. Separate repositories would have to
  wait for an npm release, and the user's `min-release-age = 7` would add a week before the release installs.
- **TypeScript now, before the ports.** The originals are TypeScript, and the ports should be written against typed
  toolkit APIs from their first line.

### What worked
- The baseline passes everywhere, including QuickJS with the P4's 56 KB stack.

### What didn't work
- `find / -maxdepth 6 -type d -name compiler-workbench` found nothing (the checkout is `2026-11-24--compiler-workbench`)
  and ran past the 2-minute limit. I stopped it; the README's link gave the name.
- `grep -rn … --include=*.md` in zsh: `no matches found: --include=*.md`. Quoting or a pipe through `grep '\.md:'` works.

### What I learned
- The toolkit is dynamic by design:
  - a builder's methods are created per op (`opsProto[name] = function …`), and fragments' builder members shadow
    them (`builderProto` over `opsProto`);
  - attributes become getters on each op's value prototype;
  - with checks on, values, builders, analyses and bindings are Proxies.

  The TypeScript types have to describe this from the outside. An IR's type has to carry its ops, their argument
  counts and attribute types, and the members its fragments add.
- The tests' misuse cases (`b.ad(x, x)`, `x.vlaue`) become compile-time errors in TypeScript. Kept as
  `@ts-expect-error`, they show what the types catch, while the runtime checks still matter for JavaScript users.
- No GPU and no `nvcc` on this machine (`nvidia-smi: command not found`), which matters for the tensor port's CUDA
  output later.

### What was tricky to build
- N/A (no code yet).

### What warrants a second pair of eyes
- The workbench's tensor tests include `*-gpu.test.mjs` files. Whether they ran on a GPU machine or were skipped
  without one is not established yet; it decides how the tensor port can be checked.

### What should be done in the future
- Separate tickets for the three applications, after this one.

### Code review instructions
- N/A.

### Technical details
- Workbench branches: its main checkout is on `research/r5`; `origin/main` is 49c5da5 ("Merge pull request #6 from
  wesen/irwb-143/mir").

## Step 2: The monorepo layout

The toolkit moves into `packages/toolkit` unchanged, and the repository root becomes a private npm-workspaces root
(`packages/*`, `apps/*`). The JavaScript is untouched, so the same 27 tests must pass from the new place. They do.

### Evidence and commits
- `git mv src test docs scripts package.json README.md packages/toolkit/` (history follows with `git log --follow`);
  `LICENSE` copied into the package, because npm packs only the package directory. `repository.directory` is now
  `packages/toolkit`.
- Root `package.json`: `private`, `workspaces: ["packages/*", "apps/*"]`, `test`/`build` run across workspaces.
  `npm install` wrote a `package-lock.json` that links `@go-go-golems/compiler-toolkit` to `packages/toolkit`.
- `npm test` at the root: `ℹ tests 27`, `ℹ pass 27`, `ℹ fail 0`, twice. In `packages/toolkit`:
  `node scripts/doc-outputs.mjs` succeeds; `npm pack --dry-run --json` gives
  `@go-go-golems/compiler-toolkit@0.1.0`, 20 files, none outside `src/ docs/ README.md LICENSE package.json`.
- New root `README.md` (what is where), `AGENTS.md` (rules for the toolkit and for `apps/`). Both workflows: `npm ci`
  first; the toolkit steps run in `packages/toolkit`; publishing runs `npm publish` there, so the trusted publisher
  (repository, `publish-npm.yml`, environment `npm-production`) is unchanged. Actions moved to `@v7`, as in
  gb-riscv32, for the Node 20 deprecation.

### Noteworthy decisions or failures
- The applications' rule in AGENTS.md: they import `@go-go-golems/compiler-toolkit` by name, never a relative path into
  `packages/toolkit`, so they use the toolkit exactly as an outside user would.

### Remaining requirements and next action
- The TypeScript conversion of `packages/toolkit`.

## Step 3: The sources in TypeScript, and proof that they run the same code

Every file under `packages/toolkit/src` is now TypeScript (`git mv` first, so history follows), and a new
`src/types.ts` carries the types an IR has. The point of the conversion is the user's side: an IR's type is grown by
`.op(…)` and `.use(…)`, so a builder of that IR has one typed method per op and `v.is('const')` narrows a value to
one whose attributes are typed fields. Inside, the code is the same JavaScript with annotations. Because I rewrote
1,200 lines of `ir.ts` by hand, a type check and the tests were not enough proof of that: a script strips the types
and compares the token stream with the `.js` at HEAD, and every remaining difference was read.

### Prompt Context
**User prompt (verbatim):** see Step 1 ("can we make the toolkit typescript, actually?").
**Assistant interpretation:** Convert the toolkit's sources to TypeScript without changing what they do, typed so that
an IR defined with the toolkit gives typed builders and values.
**Inferred user intent:** Applications (the three ports) written in TypeScript get real checking from the toolkit's
types, and the published package ships declarations.
**Commit (code):** not yet; the tests and scripts are next.

### What I did
- `src/types.ts`: one generic `Shape` `{ ops, value, builder }` per IR. `IR.op<const N, const A, const C>` returns
  `IR<WithOp<S, N, { args: C; attrs: A }>>`; `use(...frags)` folds the fragments' shapes in (`WithFragments`, read from
  each fragment's `declare readonly _shape`). `BuilderOf<S>` = the `Builder` class, one method per op (`OpMethods`,
  argument count as a tuple, then the attributes), and the fragments' builder members, which hide op methods of the
  same name as the run time does. `Val<S>`, `ValOf<S, K>` (attributes as typed fields, `attrs` typed),
  `ValueOf<typeof IR>`, `BuilderOfIR`, `ModuleOf`, `FnOf`, `BlockOf`; `OpSpec<A, C>` (its `eval` receives typed attrs);
  `AnalysisLike`/`ResultOf`/`Results` for `fn.get(…)` and `pass.needs(…)`.
- `ir.ts`: `Value`, `Builder` (made with `Object.create`) have only `declare` fields; `is()` is the type predicate
  `this is ValOf<S, K>`; `Fn.values(kind)` and `Fn.get(analysis)` are typed; `Module.fn(name, params, body)` passes the
  body one typed value per parameter name. `frag.ts`: each built-in fragment has an explicit shape (`CfgShape`,
  `SsaShape`, `EdgesShape`, `MachineShape`); builder members are typed with a `this` parameter
  (`br<T>(this: T, to): T`) so `b.br(head).at(head)` keeps the builder's full type.
- `rules.ts` (`RuleSet<S>`, `Bindings`), `pass.ts` (`Pass<V, N>`: `.needs({...})` types the analyses the lambdas get),
  `lower.ts` (`Lowering<F, T>`, each case gets `ValOf<F, K>` and a `BuilderOf<T>`), `stages.ts` (`StageGraph<N>`:
  each node's value type, so `get('asm')` is typed), `data.ts` (`attr<T>`), `std/*` (graph views generic in the node
  type; `dominators`/`loops` overloads for a view or a function).
- `npx tsc -p tsconfig.build.json --noEmit` is clean. The build config sees plain ES2022 and no Node types, so a
  Node-only API in `src/` is a type error (QuickJS lacks them). That made `console` unknown: a `print(text)` in
  `diag.ts` reaches it through `globalThis`, and the `print()` methods use it.
- `scripts/01-compare-stripped.mjs` (this ticket): strips each `src/**/*.ts` with `node:module`'s
  `stripTypeScriptTypes`, tokenizes it and the `.js` from a git revision, and prints the differences of a token LCS.
- Tests and scripts import `@go-go-golems/compiler-toolkit` now (the workspace link; `--conditions=ctk-source` gives
  `src/index.ts`); their content is still JavaScript.

### Why
- One `Shape` type parameter, instead of separate parameters for ops, value members and builder members, keeps every
  class at one parameter (`Fn<S>`, `Block<S>`, `Module<S>`) and lets `ValueOf<typeof Mini>` work without the user
  writing a type.
- `declare` for every class field the constructor assigns: a plain field declaration is a JavaScript class field,
  defined before the constructor body runs. With `declare` the stripped code, and the emitted `dist/`, is the old
  JavaScript.

### What worked
- Tests on the TS sources, unchanged test content: `node --conditions=ctk-source --test test/*.test.ts` →
  `ℹ tests 27`, `ℹ pass 27`, `ℹ fail 0`; the same with `TK_CHECKS=1`.
- `scripts/doc-outputs` from a worktree at HEAD (the JS toolkit) and from the TS sources: 41 lines each, `cmp` reports
  no difference.
- The final comparison: every remaining token difference is an import path (`.js` → `.ts`), `print` for `console.log`,
  a `declare`d type moved out, a local alias (`const argc = this.edgeArgc`, `const from = this.block`,
  `const inc = v.incomingBlocks`), parentheses left by a stripped `as`, `?? null` where the old value was `undefined`
  and only tested for truth, `tk` built as `tkObject` then wrapped, and new exports (`Op`, the classes from `index.ts`).

### What didn't work
- `npx tsc -p tsconfig.build.json --noEmit`, first run: `src/ir.ts(616,5): error TS2584: Cannot find name 'console'`
  (six places), `src/std/dataflow.ts(32,17): error TS2394: This overload signature is not compatible with its
  implementation signature.`, `src/std/passes.ts(56,69): error TS7006: Parameter 'x' implicitly has an 'any' type.`
  Fixed with `print`, an implementation signature on `Problem<any, any>`, and annotations.
- The comparison script's first run printed "context.ts: 2 tokens before, 2 after": the tokenizer had no rule for a
  lone `=`, and a failed sticky `exec` resets `lastIndex` to 0, which hid the stop. Fixed (`=` added; the end is tracked
  and an untokenized rest is printed).
- The first real comparison found six things that were not the same code, all mine, all put back:
  `describe` printed `String(x)` (it was `${x}`); `op(name, spec = {})` had become `spec ?? {}` (null would have been
  accepted); `fire` called the rule's `to` as a bare function (it was `rule.to(…)`, with `this` the rule); a loop's
  `depth: 0` was in the object literal (it is assigned after, which keeps the old key order); class fields were plain
  declarations; and `index.ts` had lost the named export `TkError`.

### What I learned
- `Val<any>` is `any` (an intersection with `any`), so inside the toolkit, code that works on `Fn<any>` is untyped; the
  types do their work where an IR's own type is known, which is the applications' code.

### What was tricky to build
- Fragment builder members need to return "the builder this was called on" with its full type. A `this: T`
  parameter does it without the fragment knowing the IR.
- `std.dominators` and `std.loops` are both functions and analyses (`on: 'cfg'`, and `Fn.get` uses the function's
  `name` in its messages), so they stay named function declarations with overloads and a property assigned after.

### What warrants a second pair of eyes
- `types.ts` `AttrTail`: an op with several attributes takes them only as an object in TypeScript (positional calls
  still work at run time). Whether the applications want positional multi-attribute calls typed is open.

### What should be done in the future
- Convert the tests to TypeScript; build `dist/` and run the tests on it; the QuickJS check on the stripped sources;
  the workflows (type check, build, the pack check's file list); README and guide; the gb-riscv32 golden check against
  the built package.

### Code review instructions
- Start with `packages/toolkit/src/types.ts`, then `ir.ts` (`IR.op`, `IR.use`, `Value.is`, `Module.fn`, `Builder`).
- Rerun the comparison: `node ttmp/2026/12/05/CTK-002--*/scripts/01-compare-stripped.mjs . HEAD` from the repository
  root (until the commit; after it, against the commit before).

### Technical details
- Baseline worktree for comparisons: `git worktree add --detach <scratch>/ctk-head HEAD` (3b909aa).

## Step 4: Tests in TypeScript, a test of the types, the build, QuickJS, CI and the documentation

The tests and scripts are TypeScript now, written the way an application would write them, so they show what typed
toolkit code looks like. A new test file checks the types themselves: exact inferred types, and `@ts-expect-error`
for what must be refused. Writing it found three gaps in the types, all fixed. The package builds to `dist/`
(JavaScript and declarations); the tests type-check against those declarations and run on that JavaScript. QuickJS
runs the stripped sources. CI, publishing, the READMEs, the guide and AGENTS.md are updated, and the version is 0.2.0.
gb-riscv32's compiler, on the packed 0.2.0, still gives identical machine code on all 1,728 regions.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Finish the conversion: tests, build, checks, documentation, release preparation (no
publishing).
**Inferred user intent:** A TypeScript toolkit the three application ports can be built on, released as 0.2.0 when
the user publishes it.
**Commit (code):** see Step 5.

### What I did
- **Tests:** typed helpers (`sum(mod: ModuleOf<Mini>)`, `type Mini = ReturnType<typeof mini>`); `small`/`constIn`
  became type guards, with `v.arg(1)` bound to a name before narrowing; test 11 chains
  `mini().extend(…).extend(…).use(cost).use(forRange)` and keeps the result; the misuse lines of example 3 and of
  `.needs` carry `@ts-expect-error` (each is a type error and still a run-time one); `!` where a terminator or a `find`
  may be null.
- **`test/types.test.ts`** (5 tests): `expect<Equal<…>>()` for builder results, attributes (optional ones included),
  `attrs`, `is()` narrowing, `values(kind)`, module types, fragment members, chained builders, edges, `fn.get`,
  `.needs`, `tk.pass<V>`, lowering cases and stage graphs; `@ts-expect-error` for wrong argument counts, attribute
  types, unknown ops, a lowering case for a missing op, a stage dependency that is not a node, a reserved attribute.
- **Types changed:** `Val<any>` is `AnyValue` (was `any`), `BuilderOf<any>` is `AnyBuilder`; `Value` has a second type
  parameter, its attributes, so a narrowed value's `attrs` is exactly its op's; `ReservedAttr`/`NoReservedAttrs` make
  `.op` refuse an attribute named like a value member; `tk.analysis`'s function parameter defaults to `Fn<any>`;
  `Loop.values()` and `ValueOfBuilder` use `Val`.
- **Build:** `npm run build` (`tsconfig.build.json`) writes `dist/` (JS, `.d.ts`, maps). `tsconfig.dist.json`
  type-checks tests and scripts with no `ctk-source` condition, so through `dist/index.d.ts`; `test:dist` runs it and
  the tests on `dist/`.
- **QuickJS:** `quickjs-check.mjs` strips `.ts` with `stripTypeScriptTypes`, maps the package name to `src/index.ts`,
  bundles `export { … } from '…'`, defaults to `test/*.test.ts`.
- **CI:** `test.yml` adds `npm run test:dist`, runs `doc-outputs` through its npm script, and the pack check now allows
  `dist/` and requires `dist/index.js`, `dist/index.d.ts` and `src/index.ts`. `publish-npm.yml` runs `test:dist` too.
- **Docs:** guide section 17 "TypeScript" (Reference is 18), setup and QuickJS sections; README description, install,
  a TypeScript subsection, source layout, testing, releasing, status; root README (node 22.18 for development);
  AGENTS.md (erasable TypeScript only, `declare` fields, tests on sources and build, types tests, apps in TypeScript);
  design.md: file names, and a dated note under the open question on declarations.
- **Version** 0.2.0; root `engines` `>=22.18`; `npm install --package-lock-only` synced the lock.

### Why
- A types test is the only way to test declarations: the run-time tests pass whatever the types say.
- `tsconfig.dist.json`: the published declarations are what users get; checking the tests against them catches a
  declaration that `src/` gets right and the emitted `.d.ts` loses.

### What worked
- `npm ci`, then `npm test`: the type check, then `ℹ tests 32`, `ℹ pass 32`, `ℹ fail 0` twice (checks off, on).
- `npm run test:dist`: the build, the type check against `dist/index.d.ts` (`--explainFiles` shows
  `packageId '@go-go-golems/compiler-toolkit/dist/index.d.ts@0.1.0'` at the time), 32/32 twice.
- `npm run -s doc-outputs` is byte-identical to the JS toolkit's output at 3b909aa (`cmp`).
- QuickJS (`QJS_STACK=57344`, the runner in the gb-riscv32 lab worktree `agent-a82d0f832c2bb2eb4`):
  `passed 4/13/10/5, failed 0` for blocks/examples/more/types, checks off and on.
- Node 22.22.1: 32/32 on the sources and on `dist/`, checks off and on (TAP reporter: `# pass 32`, `# fail 0`).
- The pack check: 85 files, 148,183 bytes packed, none missing or extra.
- gb-riscv32 at 1e32fdf in a scratch worktree, with `node_modules/@go-go-golems/compiler-toolkit` = the packed
  tarball (resolves to `dist/index.js`): `npm test` 7/7; `npm run golden`: `sml: records equal; 265 regions, 0 differ;
  11.6 s`, `metroid2: … 521 regions, 0 differ; 17.2 s`, `sml2: … 942 regions, 0 differ; 25.2 s`. The same check on
  the published 0.1.0 (the main checkout): 11.8 s, 20.1 s, 28.3 s, all equal. Same code, so the time difference is
  run-to-run variation, not a speed-up; what it shows is that 0.2.0 is not slower.
- The README quick start, saved as a `.ts` file, type-checks and prints the README's output; the TypeScript
  snippets of the README and of guide section 17 were checked the same way (expected errors as `@ts-expect-error`).

### What didn't work
- `npx tsc -p tsconfig.json` on the unconverted tests: 86 errors, mostly implicit `any` in helpers; the rest are
  listed under "What I learned".
- The types test, first run: `test/types.test.ts(25,10): error TS2344: Type 'false' does not satisfy the constraint
  'true'.` (`one.attrs` was `{ [name: string]: any } & { value: number }`), the same at line 31 (an attribute named
  `pure`, which the value's `pure` getter shadows), and at line 83 (`t.cost`: a fragment builder member returned `any`).
- Then, at run time: `TypeError: op call: attr 'name' would hide the value member 'name'`: my test op's attribute.
  That is twice that a reserved name went unnoticed until run time, so the types now refuse them.
- With `TK_CHECKS=1`, two types tests failed: `mini value %2 (add) has no 'value'`. The `@ts-expect-error` lines also
  ran, and with checks on, reading a missing member throws. They are assertions now.
- `npm run test:quickjs`, first run: `SyntaxError: invalid redefinition of lexical identifier` in every bundle:
  `index.ts` imports `IR` and re-exports it, and the new re-export rewrite declared it twice. Re-exports are now
  properties of the module's exports.
- The QuickJS runner is not at `2026-12-04--gb-riscv32/build/qjs/qjs-run`; CTK-001's diary names the worktree.
- Node 22.15.0: `TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension ".ts"` (type stripping is default
  from 22.18): development needs 22.18; the package's JavaScript does not.
- A Bash `rm -f $S/*.tgz` was refused by the harness's safety check (a removal through a variable); it was not needed.

### What I learned
- What TypeScript code does differently from the JavaScript in the guide: an IR is extended by keeping the result of
  `.use`/`.extend` (a type cannot change in place); a helper that tests a value is a type guard; a value from a call
  narrows once it has a name; a fragment's builder member that returns a value uses `this: T` and
  `ValueOfBuilder<T>`; ops added in `.define` need its type argument.
- An intersection cannot override a property: `Value`'s open `attrs` record absorbed the op's typed attributes.
  A type parameter for the attributes can.

### What was tricky to build
- `Same` instead of `Equal` for the chained builder: the two types are mutually assignable but not written alike, and
  the strict `Equal` check compares the written form.

### What warrants a second pair of eyes
- `ReservedAttr` is `keyof Value<any>` plus the instance fields; the run time checks `a in Value.prototype` plus its
  own list. They agree today; a new `Value` member enters both.
- The `ctk-source` condition ships in the published `exports`. Node does not strip types under `node_modules`, so it
  only works through the workspace link; outside, nobody sets that condition.

### What should be done in the future
- Publishing 0.2.0 is the user's: the tag `v0.2.0`, then the publish workflow (dry run first). gb-riscv32 can move
  to it after that (its `min-release-age = 7` applies).
- Then the applications: query, tensor, typed, each its own ticket.

### Code review instructions
- `packages/toolkit/test/types.test.ts` shows what the types promise. `src/types.ts` `ValOf`, `BuilderOf`,
  `NoReservedAttrs`; `src/ir.ts` `Value<S, A>`.
- Validate: `npm ci && npm test`; in `packages/toolkit`: `npm run test:dist`, `npm run -s doc-outputs`,
  `QJS_STACK=57344 QJS=… npm run test:quickjs`.

### Technical details
- Scratch locations used: the baseline worktree of 3b909aa, the gb-riscv32 worktree with the packed toolkit, the
  QuickJS bundles; all in the session's scratch directory, none in either repository.

## Step 5: The commit

The TypeScript conversion is commit 8c43bd7 on `ctk-002/typescript` (the monorepo layout was 3b909aa). Not pushed.

### Evidence and commits
- `8c43bd7` "CTK-002: the toolkit in TypeScript (0.2.0): typed IRs, dist/ with declarations, the same run time".
- Git records several sources as deleted and added rather than renamed (`src/frag.js`, `index.js`, `stages.js`,
  `std/*.js`): the typed files differ too much for its rename detection. `git log --follow` will not cross them; the
  history is at 3b909aa and before.

### Noteworthy decisions or failures
- The version is 0.2.0 in `package.json`, but nothing is tagged or published.

### Remaining requirements and next action
- Push and a PR when the user asks; publishing 0.2.0 is the user's call. Then the first application ticket (query).

## Step 6: The pull request, the vault report, and the three application tickets

The user asked for a report, a PR and the three compilers in one message. The PR came first, then the report, which
cites it. The compilers are now three tickets, each worked by its own agent in its own worktree.

### Prompt Context
**User prompt (verbatim):** "ok,  write a detailed project report for the obsidian vault as a deep dive technical
analysis blog post using a textbook writing style (no analogies, see skill).      
 Commit and push the bsidian vault when done (go-go-parc vault).   

Then, build all 3 compilers. each with their own ticket. Make a PR before that"
**Assistant interpretation:** Open a PR for this branch; write a textbook-style deep-dive report on CTK-002 in the
go-go-parc vault and push it; then port the three workbench languages as `apps/query`, `apps/tensor`, `apps/typed`,
one ticket each.
**Inferred user intent:** The TypeScript toolkit reviewed as a PR and documented durably, then the real applications.

### Evidence and commits
- `git push -u origin ctk-002/typescript`; `gh pr create …` → https://github.com/go-go-golems/compiler-toolkit/pull/1.
- Vault: `Projects/2026/12/05/PROJECT REPORT - compiler-toolkit - The Toolkit in TypeScript - An IR as a Type, the
  Same JavaScript Underneath, and a Monorepo for Its Compilers - A Technical Deep Dive.md` (7,563 words), go-go-parc
  commit `7101321`, pushed. Only that file was staged; other untracked vault files are not mine.
- Rereading the draft against this diary found two errors before the push: section cross-references off by one, and
  section 6 attributing the `Val<any>` defect to the types test (it came from the conversion; the types test's third
  failure, line 83, was the fragment builder member returning `any`). Both corrected.
- Application tickets, each on its own branch from `3bf3246`, in worktrees under
  `~/code/wesen/go-go-golems/compiler-toolkit-wt/`: CTK-003 `ctk-003/query`, CTK-004 `ctk-004/tensor`, CTK-005
  `ctk-005/typed`. `npm ci` in each; the toolkit's `npm test` 32/32 in both modes there.
- Reference: the workbench at origin/main `49c5da5`, a detached worktree in the session scratch directory, `npm ci` and
  `npm run build`; `node tools/query.mjs corpus/query/star/main.sql --rows 3` prints the plans.

### Noteworthy decisions or failures
- No GPU here (`nvcc not found`, `CUDA_REMOTE_HOST` unset). The tensor port's brief asks for a C target of the same
  schedules, run with gcc against the f32 evaluator, plus a structural comparison of the CUDA source with the
  workbench's, and an optional syntax check with clang.
- Each application agent keeps its own diary in its ticket and may change the toolkit only in small separate commits
  with tests, to be merged afterwards.

### Remaining requirements and next action
- Review and integrate the three branches as their agents finish.
