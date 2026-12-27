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
