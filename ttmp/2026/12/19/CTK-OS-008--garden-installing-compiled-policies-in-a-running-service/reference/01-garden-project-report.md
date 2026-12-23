---
Title: Garden project report
Ticket: CTK-OS-008
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Installing a policy while its service keeps running"
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Installing a policy while its service keeps running

A client requests five units from a service with exactly five units left. The service says yes. The administrator installs a new program. The same client presents the same question to the same endpoint with the same balance and receives no. We can account for the entire change by following one comparison through a compiler and one version through a broker.

Garden asks how much of a service's decision making can be programmable while the service retains control of the resource. The prototype embeds a small expression compiler in a PatchOS endpoint. Each accepted expression becomes a closed WebAssembly function. The kernel's ordinary grant mechanism separates the authority to install that function from the authority to ask it a question.

> [!summary]
> Replacing unsigned less-than-or-equal with unsigned less-than changed only the exact-fit decision. A third program answered yes to every request, including an unaffordable one. The resource owner still blocked the oversized debit. These observations distinguish policy, authority and accounting.

## A controlled comparison

A straightforward experiment would spend five units, change the policy and try to spend five more. The second request would encounter an empty account. It would tell us nothing about which comparison the new function used.

Garden provides check and spend. Both invoke the installed function on the actual balance. Only spend can reduce that balance. With check we can observe the same resource before and after publication. Choose costs just below, at and just above the remaining amount. For an integer comparison the neighboring cases are useful controls.

| Input cost | Version 1, cost ≤ remaining | Version 2, cost < remaining |
| --- | --- | --- |
| 4 | yes | yes |
| 5 | yes | no |
| 6 | no | no |

These are measurements from `npm run -s demo -w os/garden` with a five-unit capacity. The upper and lower controls agree. The equality case alone distinguishes the programs, and the history records five units remaining on every row.

## An expression is a sequence of typed operations

The administrative input consists of whitespace-separated tokens. The two names cost and remaining refer to parameters. A decimal word is a constant. A comparison consumes two words and produces a predicate, a Boolean answer. The operators and and or consume predicates. The notation puts the operation after its operands, so a reader can evaluate the expression from left to right.

Consider this policy.

```text
cost remaining < cost 0 == or
```

It admits a request that would leave some capacity. It also admits a zero request at zero capacity. At each step the compiler retains values on a stack. We can write the stack for inputs 5 and 5 to understand the program. In the compiler the stack holds intermediate representations of those values.

| After reading | Conceptual stack, bottom first |
| --- | --- |
| cost remaining | word 5, word 5 |
| < | predicate false |
| cost 0 | predicate false, word 5, word 0 |
| == | predicate false, predicate false |
| or | predicate false |

A machine representation alone cannot enforce these rules. Both operands and predicates fit in a WebAssembly i32. An unchecked emitter could accept `1 1 and` as an integer bit operation. The language requires two predicates there. The compiler therefore stores a predicate flag next to each Mid value, checks it when applying an operator, and verifies the final stack contains exactly one predicate.

## Why a compiler is useful here

An interpreter could evaluate this tiny language directly. Compilation tests a more general architecture. The service accepts source when policy changes. Ordinary requests then call the resulting function through a fixed interface. An installation time check establishes which values the function may access and which operations it may perform.

```mermaid
flowchart TD
  A[Admin grant] --> S[Policy source]
  S --> M[Type check and emit Mid]
  M --> W[Generate WebAssembly]
  W --> P[Publish version and callable]
  C[Client grant] --> D[Dispatch check or spend]
  P --> D
  D --> I[Enforce remaining capacity]
  I --> H[Record version and balances]
```

The Mid builder declares an export accept with two i32 parameters and one i32 result. Operand names select those parameters. Constants produce i32 definitions. For a binary operation, pop the right operand first and then the left. Reversing them would change the direction of a comparison. The emitter uses `i32.lt_u` and `i32.le_u` because a resource quantity is unsigned.

The distinction is observable at the limits. The value 4294967295 occupies the same bits as signed −1. A signed comparison with 2 would incorrectly accept that large cost as smaller. The regression case compares the maximum unsigned value and a small value through an expression combining equality, and and or. This exercises both the constant representation and the consumer of the resulting bits.

There is no syntax for jumps, loops, recursion, memory operations or host imports. Each input token contributes at most one new value operation. A finite valid source therefore describes finite straight-line work. The compiler uses the workstation's existing wire and work limits for input bytes and token count. That argument bounds the source language. It gives no real-time latency bound on an optimizing compiler.

## The point of installation

A service begins with a deny-all version zero. The administrator sends source through a grant permitting install. The handler constructs the candidate before assigning a new version. A parser or compiler error leaves the existing function available. The tests install a working program, submit a comparison missing an operand, then inspect the current revision and run another operation.

```text
candidate = compilePolicy(source)
active = { version = previous.version + 1, candidate }

at dispatch:
    before = remaining
    accepted = active.test(cost, before)
    allowed = accepted and cost <= before
    if spend and allowed: remaining = before - cost
    retain version, cost, before, accepted, allowed, remaining
```

Dispatch is synchronous within the service handler. There is no suspension between applying the policy and debiting the account. The broker can queue calls before that handler runs. An earlier submission timestamp alone therefore says little about the version used. The history records the version at dispatch. Introducing an asynchronous decision function would require another rule for keeping the observed balance current across a suspension.

## Test the limits of delegated judgment

The third program, `0 0 ==`, always answers true. When the client requests six units the record shows accepted true, allowed false and remaining five. A following spend of four records accepted true, allowed true and remaining one. The service's invariant is local. Given a nonnegative balance B and cost C, a permitted debit requires C ≤ B. Then B − C is a nonnegative integer. No property of the uploaded program is needed for this arithmetic argument.

The installation grant protects a different invariant. A client invoking install through its own grant receives a denial. Role separation is meaningful only when the host passes the client its request function alone. Handing the client the entire host control object would include the administrative closure.

All three sample modules occupied 62 bytes on this build. Their decisions differed. Size is a useful observation about generated code and a poor proxy for policy semantics. A useful follow-up experiment would vary expression length, measure compilation separately from repeated invocation and find the workload at which paying the installation cost is justified.

## Reading the implementation

The experiment is in `compiler-toolkit` on `ctk-os/research`. Inspect revision `a3542c7ba6` with `git show a3542c7ba6`. Paths below start at `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ctk-os-research`. The intern guide and experiment record are in `ttmp/2026/12/19/CTK-OS-008--garden-installing-compiled-policies-in-a-running-service`.

- `os/garden/src/index.ts` — Verifier, lowering, replacement, grant provisioning and bounded decision history.
- `os/garden/test/policy.test.ts` — Exact fit, failed installs, client authority and unsigned comparisons.
- `os/pulse/os/kernel.ts` — Owner queues, method checks and existing resource limits.
- `os/pulse/workstation/policy.worker.ts` — A selector evaluated on a simulated queue, with a different execution model.
- `packages/run/src/run/web.ts` — The WebAssembly instance used to call the generated function.
