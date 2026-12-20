---
Title: Garden intern guide
Ticket: CTK-OS-008
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Replace an admission policy on a live endpoint and show which version made each decision."
LastUpdated: 2026-12-19T22:08:55.111301987-05:00
WhatFor: ""
WhenToUse: ""
---

# Garden and the point at which a service adopts a program

Suppose a storage service has exactly five units left. A request asks for five units. One administrator wants to admit the request. Another wants to reserve at least one unit. Both agree that six units must be denied. The difference between the policies is a single equality case, which makes the experiment unusually easy to interpret.

Build a running service with a stable endpoint. A privileged client installs the first policy, a second client makes a request, and the administrator installs the stricter policy. Keep both clients and the same service instance alive. Record the policy version and decision for each request.

## Separate the decision from the effect

A policy is a program that computes a choice from data the service supplies. The service owns the real resource. It determines the remaining capacity, validates the requested amount and enforces a hard limit even when the installed program returns true. The client may influence the decision through its request. It cannot supply its own authoritative remaining balance.

The simplest variant would be a JavaScript callback. It could capture a host object and change unrelated state. A fixed menu of built-in comparisons would make validation trivial but would leave no compiler experiment. Use a small pure expression language with explicit inputs. Its finite list of operations bounds the generated work and its absence of host calls keeps the decision local.

```text
install grant --> validate expression --> build Mid --> generate Wasm
      |                                                   |
      |                                          publish version V
      |                                                   |
use grant ------> dispatch --> read V once --> decide --> record V
                                               |
                                    service enforces capacity
```

In this diagram an installation replaces one complete function and its version. If compilation fails, no client should observe a partly installed function. The boundary is the service's dispatch of a decision. Queue time and response delivery can differ from dispatch time.

## Read a working example first

- `os/textbook/chapters/11-extensible.md` and `12-verifiers.md` introduce uploaded code and what a verifier must establish before execution.
- `os/pulse/workstation/policy.worker.ts` runs a selector over a simulated queue with a work budget. Garden applies a small verified language directly to a live service.
- `os/pulse/os/kernel.ts` implements endpoints, grants and asynchronous dispatch. A caller gets the methods listed on its grant. Install and use belong to distinct grants.
- `os/courier/examples/programs.ts` shows how to define a typed function with `mid.program()`. `packages/run/src/run/web.ts` exposes `instantiateWeb`. Use the Wasm backend through the workspace export `@go-go-golems/ctk-backend/wasm`.

A probe compiled unsigned less-than-or-equal on two i32 parameters and returned 1 for 2 and 3. The remaining work is to make every program accepted by the verifier lead to a correctly typed function and to publish that function safely.

## A language with a checkable cost

Represent the input as a sequence of whitespace-separated tokens in postfix order. A binary operator consumes the two values already available to its left. The first program reads `cost remaining <=`. The second reads `cost remaining <`. Allow unsigned 32-bit literals and comparisons combined by Boolean operators. Keep a distinct verifier type for a truth value even though machine code represents it as an integer.

| Tokens | Inputs | Result |
| --- | --- | --- |
| cost, remaining, decimal literal | none | unsigned word |
| <, <=, == | two words | Boolean |
| and, or | two Booleans | Boolean |

For `cost remaining <= cost 0 == or` the stack after the first comparison holds a Boolean. The next comparison adds a second Boolean and or reduces the two to one. The final type matters. Returning a raw amount would let every positive amount pass an implicit truth test.

```text
for token in source:
    if an operand: push word
    else:
        pop right and left with the operator's expected type
        push Boolean
require the final stack to contain one Boolean
```

Mid is the toolkit’s typed intermediate representation. It gives each computed value a definition, so a compiler can keep the operand stack entirely at compile time and refer to earlier definitions in the generated function.

Use a typed instruction sequence to drive emission. The compiler pops operands in the same order, constructs Mid values and returns the final comparison. Emit one closed function, no imports, no loops and no memory accesses. Each operator consumes values already produced. The number of emitted operations is bounded by the number of tokens. Enforce the existing broker's work and wire budgets before accepting policy source. Those bounds address input size. They are separate from the service's capacity check.

## Make revision identity observable

Implement `compilePolicy(source)` and a service installer in `os/garden/src/index.ts`. The compiler returns the callable and passive metadata such as instruction count and byte length. Installation compiles a candidate before replacing the live version. The service should expose an administrative install method, a decision method and a way to inspect the recorded decisions. No agent should need a restart to see the next version.

```text
dispatch(cost):
    current = installed
    remaining = limit - used
    approved = current.test(cost, remaining)
    allowed = cost <= remaining and approved
    record(current.version, cost, remaining, allowed)
    apply approved consumption when requested
```

Include a read-only decision operation or a fresh resource allocation when comparing the two policies. Otherwise the first successful purchase consumes the very resource used to judge the second policy. A difference could come entirely from the changed balance.

## Experiment and extension

Run `npm run demo -w os/garden` after linking workspaces. Compare costs 4, 5 and 6 at capacity 5. These are the immediate neighbors and the boundary itself. Capture revision identity alongside every decision.

- Attempt a malformed program with an operand missing and verify the last good policy still decides the next request.
- Ask an ordinary client to install. The endpoint must require the method grant.
- Install an always-true comparison and attempt a purchase above capacity. Then make a permitted purchase and show the remaining capacity changed exactly once.
- Inspect the compiler metadata. Record the measured WebAssembly size as an observation, never a required byte count.

The hypothesis is that a replaceable decision program can change admission while preserving ownership of the resource. Deliberately varying policy, cost and client authority independently makes that hypothesis testable.

## Later

- A queue scheduler needs fairness experiments on evolving workloads.
- Richer languages need an explicit bound on iteration or a fuel mechanism.
- Persisting policies across restarts requires a durable source and version record.
