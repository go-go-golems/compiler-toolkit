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
