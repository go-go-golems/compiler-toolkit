---
Title: Reviewing the six browser language changes
Ticket: CTK-JS-ASYNC-001
Status: active
Topics:
    - js
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Review order, evidence and scope for the six JS host language changes."
LastUpdated: 2026-12-12T20:19:09.746306346-05:00
WhatFor: "Prepare the implementation branch for review."
WhenToUse: "Before opening the CTK browser language PR."
---

# Reviewing the six browser language changes

## Change proposed for review

The browser compiler can now run a multi-file JavaScript component that awaits a service, consumes an asynchronous sequence and formats a result with a tag. This change is confined to apps/js and its six tickets. The shared toolkit interpreter still runs a synchronous step. Applications supply trusted JavaScript and any host libraries.

## Reading order

| Commit | Change | First file |
| --- | --- | --- |
| c408744 | Verified suspension sites, activation observation, promise driver | apps/js/src/translate.ts |
| 11f504d | Generator operations, cleanup and delegation | apps/js/src/runtime.ts |
| 7ba8cac | File-qualified packages, live binding cells, cycles, dynamic import | apps/js/src/modules.ts |
| 1f8f908 | Class lowering, fields, private identity, home objects and construction | apps/js/src/front/classes.ts |
| b71daa6 | Asynchronous loop advance, close and request ordering | apps/js/src/front/generate.ts |
| beb816e | Tagged call lowering and per-runtime site identity | apps/js/src/ir.ts |
| 383bf5a | Strict writes, class naming and optional private references | apps/js/src/classes.ts |
| f382a88 | Combined browser example and user documentation | apps/js/test/browser.test.ts |

The key design choice was to split module initialization at a generator suspension. Using a getter for each exported local reuses the lexical context and the compiler's checks for reads before initialization. A direct copy of exported values fails as soon as a dependency reassigns one. Static linking covers the supplied files. Dynamic imports defer body evaluation. The session owns namespaces and mutable state.

## Evidence and review boundaries

In apps/js run the two commands below for the changed test files.

```sh
node --conditions=ctk-source --test test/language.test.ts test/front.test.ts test/browser.test.ts
TK_CHECKS=1 node --conditions=ctk-source --test test/language.test.ts test/front.test.ts test/browser.test.ts
```

Each invocation passed 22 tests. The browser example evaluates three cloned modules through esbuild's browser bundle and produces `row 41, row 42`. The React experiment rendered `<strong>row7</strong>` with the application's installed React 19.3.1. The codec experiment preserved an invalid cooked escape across the actual PatchOS JSON format with the worktree's compiler imports. Both scripts live with their respective tickets.

[PR 87](https://github.com/go-go-golems/compiler-toolkit/pull/87) adds two follow-ups. Commit `e62c421` defers dynamic evaluation and preserves the class-name temporal dead zone during computed keys. All 23 updated focused tests passed in both modes. The first checkpoint, `r4813`, had four failures of one bytecode coverage assertion. Commit `b1863e4` executes an imported template tag in that corpus. The coverage check passed in both modes. Check `npm run gate -- wait r4828` for the replacement checkpoint. The full commands are in [the diary](../log/01-investigation-diary.md).

PatchOS now carries module records into the UI session and displays activation events in System Inspector.

## Later

- Top-level await requires dependency evaluation that can suspend.
- The new constructs target the host interpreter. Native and Wasm compilation need target-specific representations.
- The focused tests cover the application path. They do not establish full ECMAScript conformance or isolation of untrusted code.

## Project reports

The six reports are committed to go-go-parc main at d5e4441.

- [CTK-JS-ASYNC-001 How an async function resumes in CTK](https://github.com/go-go-golems/go-go-parc/blob/d5e4441b89790490cf44740dfdb7e258d527d033/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-JS-ASYNC-001%20How%20an%20async%20function%20resumes%20in%20CTK%20-%20A%20Technical%20Deep%20Dive.md)
- [CTK-JS-GENERATORS-001 What happens when a generator returns during yield](https://github.com/go-go-golems/go-go-parc/blob/d5e4441b89790490cf44740dfdb7e258d527d033/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-JS-GENERATORS-001%20What%20happens%20when%20a%20generator%20returns%20during%20yield%20-%20A%20Technical%20Deep%20Dive.md)
- [CTK-JS-MODULES-001 How JavaScript modules share state within one window](https://github.com/go-go-golems/go-go-parc/blob/d5e4441b89790490cf44740dfdb7e258d527d033/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-JS-MODULES-001%20How%20JavaScript%20modules%20share%20state%20within%20one%20window%20-%20A%20Technical%20Deep%20Dive.md)
- [CTK-JS-CLASSES-001 Compiling JavaScript classes that React can construct](https://github.com/go-go-golems/go-go-parc/blob/d5e4441b89790490cf44740dfdb7e258d527d033/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-JS-CLASSES-001%20Compiling%20JavaScript%20classes%20that%20React%20can%20construct%20-%20A%20Technical%20Deep%20Dive.md)
- [CTK-JS-ASYNC-ITER-001 When an asynchronous loop may leave its producer](https://github.com/go-go-golems/go-go-parc/blob/d5e4441b89790490cf44740dfdb7e258d527d033/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-JS-ASYNC-ITER-001%20When%20an%20asynchronous%20loop%20may%20leave%20its%20producer%20-%20A%20Technical%20Deep%20Dive.md)
- [CTK-JS-TEMPLATES-001 Why a tagged template needs an identity in the compiler](https://github.com/go-go-golems/go-go-parc/blob/d5e4441b89790490cf44740dfdb7e258d527d033/Projects/2026/12/12/PROJECT%20REPORT%20-%20CTK-JS-TEMPLATES-001%20Why%20a%20tagged%20template%20needs%20an%20identity%20in%20the%20compiler%20-%20A%20Technical%20Deep%20Dive.md)
