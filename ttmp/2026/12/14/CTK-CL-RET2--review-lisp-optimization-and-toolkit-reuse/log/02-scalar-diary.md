---
Title: Scalar diary
Ticket: CTK-CL-RET2
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Native scalar protocol and consumer migration"
LastUpdated: 2026-12-15T00:03:55.065192738-05:00
WhatFor: "Track signed i64 and mixed packet support."
WhenToUse: "When extending the native scalar interface."
---

# Scalar diary

## Step 1: Determine which layer loses the high bits

The Common Lisp source tests send their own hex commands to the C host. The TypeScript wrapper previously interpreted every result other than f64 as a signed i32. I checked the actual host buffers and argument conversion before changing any callers. The host already uses uint64_t slots, so one shared scalar interface can serve both closed and live Lisp compilers.

### Prompt Context

**User prompt (verbatim)**

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assignment (verbatim)**

> Next assignment CTK-CL-RET2, guide reviewed and uploaded. Read the full guide. Own the shared NativeInstance.invoke signed i64 extension and the closed CL test migration (packages/run/src/native/instance.ts, appropriate packages/run tests and docs, apps/common-lisp/test/source.test.ts, only necessary JS/Elixir caller adjustments, RET2/log/02-scalar-diary.md and own prefixed sources). Use diary skill, scoped commits, same Gate service for tests, --here --base 6c90fb0 --no-supersede. Keep single native host implementation, exact typed mixed packets including bigint with high bits, disposal, validate counts, preserve number-only consumer types where possible. No work on other components. Let me know concrete invoke signature asap; I will integrate a second client via nativeInstance. I own coordinated checkpoint. No changes to shared gate configs, vault, ticket index etc.

**Assistant interpretation** — Extend the existing typed call and remove the duplicate process protocol in the closed Lisp tests.

**Inferred user intent** — Exercise a shared runtime boundary with two independent concrete applications.

### What I did

- Read the complete RET2 guide, `packages/run/src/native/{instance.ts,host.c,build.ts}`, `packages/run/README.md` and the actual JS, Elixir and Common Lisp callers.
- Inspected `packages/mid/src/module.ts` and `numeric.ts`. Confirmed `funcTypes` covers imported and defined function indices. The numeric helpers already convert both IEEE widths.
- Used `docmgr doc add --ticket CTK-CL-RET2 --doc-type log --title 'Scalar diary'` and renamed the generated 04 file to the assigned vacant 02 path.

### Why

- The simplest useful public contract keeps one invocation with explicit scalar types. Deriving packet slots from the signature preserves number-only callers and lets literal signatures carry exact tuple types.
- Resolve the actual export signature once. Check supplied signatures before invoking code with side effects, and verify returned word counts before decoding them. The C host has fixed capacity for 512 result words and its parser stops after 510 scalar arguments.

### What worked

- A `node --conditions=ctk-source --input-type=module` probe of a unary Mid declaration and `funcTypes` returned `[ { params: [ 'i64' ], results: [ 'i64' ] } ]`. The same probe recovered f32 value 1.25, preserved negative zero through `f64bits` and `f64`, and recovered `-9223372036854775808n` through unsigned/signed BigInt conversion.

### What didn't work

- No failure in the interface probe. The old runner's result truncation is evident in its `BigInt.asIntN(32, ...)` branch.

### What I learned

- Closed Common Lisp uses a mixed packet. The first result is an i32 count. Its bounded payload and special cells are signed i64 words.

### What was tricky to build

- A signature known only as a dynamic array needs runtime checks. A literal signature should reject a number passed for an i64 even when the number happens to be small.

### What warrants a second pair of eyes

- Check type inference for empty tuples and arrays of varying arity. Check that closed instances cannot accidentally write through reused file descriptors.

### What should be done in the future

- Implement signed scalar handling, test exact packets and failure cases, then migrate the Lisp tests and confirm downstream signatures.

### Code review instructions

- Start with the call in `apps/common-lisp/test/source.test.ts` and compare its old hand-built protocol with `nativeInstance`.

### Technical details

- Parent integration can use `instance.invoke('run', args, { params: Array<'i64'>(arity).fill('i64'), results: ['i64'] })[0]`. The result is a bigint.

## Step 2: Give each native packet slot its declared host representation

The runner now derives the type of every tuple slot from its signature. The test's mixed result has type `[number, number, bigint, number, bigint]`. Literal parameters reject an omitted field, a number in the i64 position and a bigint in the i32 position. Dynamic declarations yield a union that must be narrowed by the consumer. This exposed one overbroad declaration in JavaScript.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Implement the shared boundary and check direct callers before migrating the independent Lisp client.

**Inferred user intent** — Preserve bit accuracy and one tested lifecycle, while keeping numeric application APIs precise.

### What I did

- Reused Mid's `funcTypes` to index real export names, including aliases, and `f32`, `f32bits`, `f64` and `f64bits` to replace locally implemented floating-point conversions. This also made the whole Mid numeric scalar set available without separate protocol code.
- Checked runtime argument and signature sizes, exact parameter and result types, host parser limits, signed i64 domain and reply count. Closed instances reject subsequent calls. Failed setup and normal disposal share the same cleanup.
- Added `packages/run/test/instance.test.ts` and updated `packages/run/README.md`. The JS tier now validates its numeric boundary in `apps/js/src/tier.ts`. Elixir needed no edits.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --suites test/packages/run,typecheck/packages/run,typecheck/apps/elixir,typecheck/apps/js,typecheck/apps/common-lisp --no-supersede` through tmux before and after narrowing the JS caller.

### Why

- An i64 passes to the host as unsigned hexadecimal bits. Signed decoding takes place only on the return boundary. A throw before the call on a mismatched signature avoids invoking a stateful function with a declaration the caller cannot decode.
- The prior JS cast did not distinguish an arbitrary Mid signature from the i32/f64 number interface described in `apps/js/src/boundary.ts`. Validating the actual types resolves the mismatch without casting results back to numbers.

### What worked

- Both runs passed all twelve runner tests per mode, including the two new direct native tests. The mapped tuple probe also compiled with its negative cases enforced by `@ts-expect-error`. The high-bit probes covered signed limits, zero and both signs of 2^53 + 1, together with f32 rounding and f64 signed zero.
- The second local request `r1` for tree `c1696b3e64712e10` passed ten items including all four typechecks. The instance file took 1253.291009 ms and 832.804761 ms in job `20f699-j2`. These are test file durations. See `sources/scalar-numbers.txt`.

### What didn't work

- The first local request `r1` for tree `d68d839628a3f59d` failed the JS typecheck in job `e61c02-j6`. The diagnostic was `src/tier.ts(89,7): error TS2322: Type '(fn: string, args: number[]) => (number | bigint)[]' is not assignable to type '(fn: string, args: number[]) => number[]'.` See `sources/scalar-mixed.txt`. Narrowing the JS caller resolved the failure.

### What I learned

- The callee can infer scalar-specific typed tuples from literal signatures and arrays from dynamic signatures. Separate method overloads for Lisp, Elixir and JavaScript would encode client details in the shared runner.

### What was tricky to build

- Empty replies contain a bare `ok`. Splitting an empty string would introduce one phantom result. Explicitly decode an empty array for this case and verify the caller can invoke another function on the same still-open instance.

### What warrants a second pair of eyes

- Check the rejects in the stateful increment test. An incorrect result declaration must not increment the global. The next valid increment verifies this.

### What should be done in the future

- Migrate the closed Lisp examples and test them against the same native instance used by the specialization work.

### Code review instructions

- Read `NativeInstance.invoke` and `Packet`, then trace the two explicit signatures in `instance.test.ts`. Compare `packages/run/src/native/host.c` to the protocol bounds and parser logic.

### Technical details

- The focused `--here` request exercised Linux x64. Arm64 and the dependent application suites remain with the coordinated checkpoint.
