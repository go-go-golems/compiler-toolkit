---
Title: Implementation diary
Ticket: CTK-BROWSER-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Investigation, implementation and validation of the upstream browser changes."
LastUpdated: 2026-12-12T19:17:08.857942044-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1. Upstream the PatchOS build changes after PR #85

I reviewed #85 and branched from merge commit `91b6357c4f5b6216c66d0046ebe2f3a854ab7822`. Its native cost attribution, extension of Mid and React SSR optimizations coexist with the two browser changes. The private Mid definition gave me a useful test case for tracing Wasm values.

### Prompt Context

**User prompt (verbatim)**

> ok, we just merged #85 on the compiler toolkit repo, so I think maybe you should look at that, then probably create a new branch and move your changes over and open your own PR. then we'll have a clean basis to start the native async/await work.

**Follow-up (verbatim)**

> explain the node:crypto issue

**Assistant interpretation** — Remove the need to rewrite compiler files at bundle time. Keep the native async language feature independent.

**Inferred user intent** — Let PatchOS take an ordinary CTK revision and use the same JS and Wasm code paths other consumers use.

**Commits (code)**

- `6419874` makes the JS frontend and runtime available to browser bundles.
- `4777d56` retains direct Wasm contributors on request.

### What I did

- Compared the merge against `3d99208` and ran `git apply --check` on the existing PatchOS patch. It still applied, and the frontend still imported Node crypto.
- Created `ctk-browser-001/patchos-build` as a new worktree and opened CTK-BROWSER-001. #85 already uses the old async design's ticket number for SSR. Its renumbering belongs on the separate design branch.
- Added the `@go-go-golems/ctk-js/browser` subpath to the private workspace and the synchronous SHA-256 dependency there. The existing Node entry is still available for capture and native tools.
- Used the Wasm tree builder's direct origins on value instructions. Collected per-instruction origins during emission when requested. Combined the old postprocessing loop with emission so that a fused local pair updates the location and contributors together.
- Archived PatchOS `6ecc332` to a temporary directory and linked its CTK dependencies to this worktree. Removed the plugin imports and plugin options from its document and check scripts. Imported the browser entry in bytecode.ts, jsx.ts and ReactSession.tsx. Passed `{ keepOrigins: true }` to the Pulse compile call. The tracked PatchOS checkout and pin stayed unchanged.

### Why

Bytecode keys join profiles across runs. Node's built-in crypto module cannot be resolved by a browser bundle. Web Crypto would turn synchronous key creation into an asynchronous step. The portable hash keeps the existing signature and key format. The Wasm consumer needs the identities of Mid values even when the same constant is emitted at more than one use. An opt-in side table prevents ordinary builds from retaining the IR.

### What worked

- The isolated esbuild and VM probe evaluated a browser bundle to 7. The installed hash returned `0ff830e8c68a` for bytes `[0, 1, 128, 255]`. The full browser test compiled and interpreted `twice(21)` to 42 in a fresh VM context.
- In each workspace I ran `node --conditions=ctk-source --test test/browser.test.ts` or `node --conditions=ctk-source --test test/wasm-origins.test.ts` with checks off and with `TK_CHECKS=1`. Node reported total file times of 202 and 283 ms for JS, 1024 and 362 ms for Wasm. The Wasm assertions cover a repeated constant, the result instruction, a fused pair, location fallback and an empty synthetic origin.
- The temporary consumer passed `node check.mjs`, `node os/check.mjs` and `node workstation/check.mjs`. The first checked that Wasm multiplication resolves to the corresponding Mid instruction. The workstation compiled Counter, Inventory and Synth Studio with 5, 24 and 22 functions respectively. `node workstation/build.mjs` built a 2,105,336 byte HTML document and `node build.mjs` built a 1,053,716 byte Pulse document.
- Focused gate `r4720` passed on tree `5a621192d368e571`. The backend recorded 27 tests in each mode, and the JS and backend type checks passed.

### What didn't work

- Before the fix, `cd apps/js && node --conditions=ctk-source --test test/browser.test.ts` failed with `Could not resolve "node:crypto"` in `src/program.ts:21:27`.
- `npm install --workspace apps/js --save-exact --ignore-scripts --no-audit --no-fund @noble/hashes@2.5.0` reported `No matching version found for @noble/hashes@2.5.0 with a date before 12/5/2026, 7:17:47 PM.` Asking npm for the eligible 2.x version selected 2.4.0.
- The first sandboxed `npm run -s gate -- plan test --base 91b6357` failed with `error: unable to create temporary file: Read-only file system`. Running the planner with permission to use the worktree Git index worked.
- An early negative run of `node --conditions=ctk-source --test test/wasm-origins.test.ts` before adding the implementation exited with `'test failed'` after 131.7 s. It gave no narrower cause. I replaced the deep comparison of graph objects with checks on list lengths and individual node identities. The final tests complete in about a second or less.

### What I learned

The previous PatchOS build supplied its own esbuild source overrides. The new entry can now be bundled without a loader. Selecting the whole package root would still load the Node toolchain. At the other end, a source location describes a position while a contributor gives the exact value whose own origins can be followed.

### What was tricky to build

Setting the builder origin while recursively emitting operands can incorrectly assign a parent operation to a child. Build operands before setting the current instruction's origin and clear it immediately afterwards. When local.set is followed by local.get of the same local, reuse the previous output index. This preserves earlier contributor identities while appending the second instruction's origins.

### What warrants a second pair of eyes

Review the lifetime of the opt-in contributors table and the private package subpath. The consumer keeps the originating IR for interactive inspection. Serializers should use the emitted Wasm module, which carries no graph references.

### What should be done in the future

Once merged, update the PatchOS pin, remove both plugins and switch to the new entry and emission option as in the temporary consumer. The subsequent language work can then change program.ts without interacting with a source rewrite.

### Code review instructions

Read `apps/js/src/browser.ts` and `apps/js/test/browser.test.ts`, then follow `emitModule → emitFunction → structure → emitTree` under `packages/backend/src/wasm`. Review the focused example in `packages/backend/test/wasm-origins.test.ts`.

### Technical details

```text
PASS  test ctk-browser-001/patchos-build (r4720) on tree 5a621192d368e571 after 0:03: 18 items, 18 run, 0 shared, 0 already proven
narrowed to --suites typecheck/apps/js,typecheck/packages/backend,test/packages/backend
```

`npm run -s gate -- checkpoint --base 91b6357 --detach` submitted the full checkpoint as `r4724` on the same tree. The npm lockfile change reached every suite. The submission listed 2,258 items. Its outcome is pending at the time of this entry.
