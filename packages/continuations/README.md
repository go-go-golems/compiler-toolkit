# Optional continuations for Mid

Import this workspace when a call to a function import must suspend the complete calling computation. Ordinary Mid builds have no dependency on this package. The caller supplies a standard Mid program and may restrict imports to a typed request vocabulary.

```ts
import { tk } from '@go-go-golems/compiler-toolkit';
import { planStops } from '@go-go-golems/ctk-continuations';

const plan = planStops(program);
const manifest = plan.describe();
const guest = plan.lower();

const graph = tk.graph('worker')
  .node('input', () => program)
  .node('stops', ['input'], p => planStops(p, {
    requests: [{ module: 'os', name: 'suspend', params: [], results: [] }],
  }))
  .node('guest', ['stops'], p => p.lower());
graph.stages().describe();        // runs no callbacks
graph.get('stops').help();        // computes analysis only
```

The plan owns a versioned text snapshot of the module, IR, features and profile. Rebuild with `planStops(plan.text)`. Supply the same `identify(text)` on both sides for a compact identity. By default the entire snapshot identifies the program. Each description and lowering is independent. The optional `optimize` argument to `lower` selects a Mid plan.

The supported subset has numeric request and continuation fields, direct calls and fixed typed indirect targets, a fixed wasm32 memory, active initial data and numeric mutable globals. A tail transfer leaves no pending caller. See [the analysis](src/plan.ts) for module restrictions. No runtime service is loaded here.

[Lowering](src/lower.ts) adds start and resume functions, returns a byte count before the ordinary results and writes inner frames first in eight-byte lanes below guest memory. A frame contains a site number, request arguments and live fields. The host provides the engine, image validation, a scheduler and the right to resume. See [Courier](../../os/courier) for a complete client.

## Logical guest addresses

The guest begins at `guest.base` in the engine. Initial data and constant access offsets move up by this base. The engine computes an effective address without wrapping, and its upper limit is now precisely the end of guest memory. An offset too large for the encoding saturates at the largest unsigned 32-bit offset. That still traps because the planner keeps the physical end strictly below 4 GiB.

For bulk fill and copy the dynamic base addition can wrap. Before translating an address `a` the compiler emits a volatile one-byte load at `a + base - 1` using a constant offset. This succeeds exactly when `a` is within the logical memory or just at its end. The result is discarded. The engine then checks the complete bulk ranges, including both sides of a copy. Host reads and writes translate once, at the driver boundary. The manifest, checkpoint and service arguments use guest addresses throughout.
