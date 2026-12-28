---
Title: From a scalar shader to a Gen12 thread
Ticket: CTK-GPU-001
DocType: design-doc
Status: active
---

# From a scalar shader to a Gen12 thread

## Acceptance criteria

1. For two distinct storage buffers and a multiple of eight words, each invocation owns a single output. Check raw and optimized SSA, selected code and decoded register operations against an independent scalar loop. Include wraparound, aliasing of expressions, register pressure and group boundaries.
2. Reject unsupported instructions, layouts, workgroup sizes and unsafe indexing before producing code. Exercise the importer with a real GLSL compiler and the writer with SPIRV-Tools.
3. Check both portable backends on the same inputs via separate runtime paths. Disassemble Xe-LP with Intel IGA, check the two surface descriptors and thread termination. Only a run on the target OS can establish native correctness.

## Implementation and evidence

The [source study](../../../../../../apps/shader/docs/mesa.md) separates the scalar semantics from target-specific selection, physical register hazards and driver state. The [launch contract](../../../../../../apps/shader/docs/dispatch.md) lists the assumptions for the first hardware experiment. The [catalogue](../../../../../../apps/shader/docs/passes.md) is an index of macro invocations, not a count of ported optimizations.

The executable decision was to keep effects in the map wrapper. Within a work item, i and x are arguments and the output is a return. That makes the toolkit's standard pure-expression passes applicable. The alias and indexing restrictions are mandatory for this transformation. Support for arbitrary storage accesses must introduce effectful operations and explicit alias information first.

The scalar example reached the same CPU result through glslang output, a direct GLSL template, generated WGSL and the toolkit's SPIR-V. The host runners compared 256 words for each runtime. The independent field reader covers the integer instruction profile and basic message accounting. Hardware scheduling, state and visibility remain unverified.
