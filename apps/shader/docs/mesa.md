# Following a shader through Mesa and the toolkit

This study pins [Mesa 25.3.0](https://gitlab.freedesktop.org/mesa/mesa/-/tree/mesa-25.3.0), commit [f7aeb0d](https://github.com/chaotic-cx/mesa-mirror/tree/f7aeb0d677e71b68bf2ea04b07c0b7274451deab). The code here is an independent implementation of a restricted profile. Names below identify the source of each technique. [The pass index](passes.md) names the calls in five files, including graphics paths. Regenerate it with `node docs/catalogue.mjs /path/to/mesa-25.3.0 > docs/passes.md` from this workspace. The index records static call sites. Actual execution depends on hardware, stage, shader contents, state and earlier optimizations.

## Which compiler owns which boundary?

| Application presents | Implementation work | Where the toolkit fits |
| --- | --- | --- |
| GLSL source to OpenGL | Mesa can parse, type-check and link source before lowering to NIR | Direct map parser only. No OpenGL API or linker. |
| SPIR-V to Vulkan | A driver imports a module, applies the pipeline layout and specialization, selects an implementation and creates executable state | Import or emit a SPIR-V subset. The Vulkan example uses the system driver. |
| WGSL to browser WebGPU | Validate shader and pipeline, enforce resource and execution rules, translate to a platform backend | Read and emit the map template. The WebGPU example runs through the browser or Dawn. |
| A private OS compute request | Agree on buffer views, payload, ISA, state heaps, dispatch, completion and visibility | Emit Xe-LP code and selected state packets for an OS that implements the [launch contract](dispatch.md). |

[SPIR-V's Vulkan environment](https://docs.vulkan.org/spec/latest/appendices/spirvenv.html) specifies capabilities, versions and restrictions. SPIR-V input moves source diagnosis upstream. A consumer still needs to understand result types, storage classes, entry points, decorations, capabilities, and the chosen device features. An application may supply valid SPIR-V with an incompatible layout. An importer should reject unsupported semantics before emitting code. A full Vulkan implementation also needs memory, resource lifetimes, descriptors, command recording, queues and synchronization. A loader-facing ICD needs the [loader interface](https://github.com/KhronosGroup/Vulkan-Loader/blob/main/docs/LoaderDriverInterface.md).

[WebGPU](https://www.w3.org/TR/webgpu/#shader-modules) specifies WGSL at the browser interface. [Dawn's Vulkan code](https://dawn.googlesource.com/dawn/+/1584335c0d8f61410bd7d8968ededff695c73451/src/dawn/native/vulkan/ShaderModuleVk.cpp) is one example of going through SPIR-V internally. A WebGPU implementation would need [WGSL uniformity analysis](https://www.w3.org/TR/WGSL/#uniformity), initialization, robust resource accesses, validation and error propagation. Translating typed expressions alone does not establish those properties.

## Read the Intel compute path in execution order

1. [ANV shader compilation](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/vulkan/anv_shader_compile.c) sets compiler options, lowers the pipeline layout, supplies a key and collects program data alongside code. Look for `anv_nir_apply_pipeline_layout` and `anv_shader_compile_cs`. The [SPIR-V importer](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/compiler/spirv/spirv_to_nir.c) and the driver have different responsibilities. A descriptor pair acquires a hardware location only under a layout convention.
2. [brw_nir.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_nir.c#L1017) combines generic and device-specific NIR passes. Study `brw_preprocess_nir`, `brw_nir_optimize`, `brw_postprocess_nir_opts` and `brw_postprocess_nir_out_of_ssa`. A lowering can create new optimization opportunities. The driver returns to NIR at several points.
3. [brw_compile_cs.cpp](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_compile_cs.cpp#L159) considers dispatch widths. It specializes a clone, lowers subgroup operations, optimizes and prepares SSA destruction. [run_cs](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_compile_cs.cpp#L62) constructs the payload, translates NIR, emits thread termination, builds a CFG, optimizes, assigns constants and allocates registers.
4. [brw_from_nir.cpp](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_from_nir.cpp) selects target operations and handles system values. [brw_opt.cpp](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_opt.cpp) runs a second optimization loop and legalizes regions, widths and message payloads. A memory operation can expand into multiple address calculations and a SEND.
5. [brw_shader.cpp](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_shader.cpp#L1084) ties scheduling, pressure, allocation, spilling, late workarounds and scoreboarding together. [brw_generator.cpp](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_generator.cpp) emits hardware instructions. [Compaction](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_eu_compact.c) can represent selected 16-byte instructions in 8 bytes. It does not double the execution width.
6. [genX_shader.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/vulkan/genX_shader.c#L1232) packs shader state. [genX_cmd_compute.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/vulkan/genX_cmd_compute.c#L551) emits commands. The command streamer reads packets. Execution units fetch the kernel named by the installed state. The packet stream and kernel contain different instruction languages.

## One trace that exposes four decisions

Take `dst[i] = src[i] * (1u + 2u) + (i + 0u)`. The wrapper certifies the address form and separates effects. The scalar graph has inputs `x` and `i`. Constant evaluation produces 3. An identity removes the final zero. DCE removes unused definitions. Selection uses a shift by one and an add for the factor 3, then a second add for the index. The scheduler can move independent arithmetic while preserving def-use edges. A physical register can be reused after its last read.

In the native wrapper, `i = groupX * 8 + lane`, and the address sent to a raw surface is `i * 4` bytes. The workgroup contains eight invocations by API contract. This particular compiler chooses a single SIMD8 thread for the group. A source vector with four components, a workgroup of eight invocations, and eight simultaneous lanes describe three different axes. Scalarizing a vec4 can leave all eight execution lanes occupied.

## Algorithms and proof obligations

### SSA, dominance and memory

A definition dominates a use if every entry-to-use path includes it. At a merge, each phi operand is a use on its incoming edge. [Mesa's SSA promotion](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/compiler/nir/nir_lower_vars_to_ssa.c) tracks promotable dereference paths and places phis where needed. For the supported single block a local variable reduces to a map from its ID to its most recent definition. `OpLoad` of a local reuses that definition. An input-buffer load is represented by `x` because all reads refer to the same immutable word and buffers must be disjoint. General storage loads cannot be treated this way.

[Toolkit SSA](../../../packages/toolkit/docs/guide.md) already supplies dominators, SSA construction, liveness, a dataflow solver and checks. [NIR ALU values](https://docs.mesa3d.org/nir/alu.html) carry width and component count, with opcodes determining bit interpretation. This workspace keeps every scalar result within the unsigned 32-bit domain. Extending it to floats needs rounding, NaNs, signed zero, denormals, contraction and precision permissions before reusing arithmetic rules.

### Fixed points, value numbering and dead code

[ir.ts](../src/ir.ts) iterates evaluation, rewrites, common subexpression elimination, known-bit simplification and dead-code removal. Folding and simplifying reduce expressions. CSE makes uses share a definition, exposing identities like `xor(y,y)` on the next iteration. The rewrite from multiplication by a power of two to a shift has no inverse in the pipeline. An iteration cap protects experiments with new rules. Reaching a fixed point only means these rules stopped changing the program.

[Mesa CSE](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/compiler/nir/nir_opt_cse.c) needs dominance as well as expression equality. Toolkit CSE keys pure values on operation, attributes and operands, including declared commutativity. [Mesa DCE](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/compiler/nir/nir_opt_dce.c) propagates liveness from required operations. The toolkit's use-count elimination suffices on an acyclic expression DAG. In a loop, an unused accumulator can form a self-sustaining phi cycle. Marking from roots or removing a proven dead set is then necessary.

### Abstract interpretation

[bits.ts](../src/bits.ts) associates two masks with each value. A set bit in Z is always zero, one in O is always one, and all remaining bits are unknown. The invariant is `Z & O = 0`. For an AND, `Z = Z₁ | Z₂` and `O = O₁ & O₂`. At a future control-flow merge, only facts shared by every incoming path survive. For addition, the maximum of an operand is bounded by its complemented zero mask interpreted unsigned. If the sum of maxima fits, every bit above its leading one is zero. Overflow discards this bound.

For example, `(i & 127u) + (x >> 25u)` is at most 254. A following mask of 255 does nothing. Applying the same rule to `x + 1u` would be unsound. The [NIR range implementation](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/compiler/nir/nir_range_analysis.c) handles a wider set of queries. Toolkit analysis results are cached by function revision. A mutating pass needs fresh facts after rewriting.

### Instruction selection, pressure and hazards

[select.ts](../src/select.ts) uses a second toolkit IR. For a general multiplier write `y = lo + 2¹⁶ hi`. In the ring of integers modulo 2³², `xy = x·lo + ((x·hi) << 16)`. Two unsigned 32-by-16 multiplies suffice. For a constant of the form `2^k + 1` with `1 ≤ k ≤ 31`, `(x << k) + x` avoids a constant register and both multiplies. When the coefficient fits 16 bits, the upper term vanishes. The generator selects the alternating lower or upper halfwords of a vector register through operand regioning. See [Mesa's multiplication lowering](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_lower_integer_multiplication.cpp#L140).

The list scheduler repeatedly chooses a ready value with the longest remaining chain. This is a heuristic, with equal costs and a linear search over the ready set. Long chains can win at the expense of more live registers. Last-use information comes **after** scheduling. A variable's interval lasts from its definition through its last use, including the return payload. The allocator reserves a fresh destination before freeing dying sources to avoid overlapping halfword regions. Mesa uses [interference graphs and spill costs](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_reg_allocate.cpp#L698) and [multiple scheduling strategies](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_schedule_instructions.cpp). Our single-block allocator uses whole GRFs and fails at exhaustion.

SSA removes many name conflicts. Register reuse can reintroduce write-after-read and write-after-write hazards. Out-of-order SEND completion also needs tracking. [Mesa's scoreboard lowering](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_lower_scoreboard.cpp#L24) solves dataflow over physical register uses. Our restricted stream uses conservative register distances and a fixed token for one read, an explicit wait, a write and EOT. Register readiness does not establish host memory visibility.

## What would make the next port meaningful?

| Extension | Required reasoning | First counterexample to test |
| --- | --- | --- |
| Branches, loops and phis | Dominance, executable edges, parallel copies and critical edges | Swap two loop variables without overwriting one |
| Divergence, masks and barriers | [Divergence analysis](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/compiler/nir/nir_divergence_analysis.c), reconvergence, active lanes and collective legality | Inactive lanes must never write past the last element |
| General buffers and textures | Alias analysis, layout, address ranges, descriptor selection and robust accesses | Same address loaded on both sides of a store |
| Multiple SIMD widths | Payload layouts, register constraints, occupancy and cost models | A subgroup reduction with a short final group |
| General register allocation | Register classes, interfering intervals, spill and reload placement, pressure-aware rescheduling | Several live multi-GRF operands plus a SEND response |
| Post-RA dependency tracking | Per-region read/write hazards, token reuse and control-flow joins | Reuse of a SEND payload before the hardware finishes reading it |
| Full driver integration | Command validity, isolation, lifetimes, visibility, fences, reset and generation-specific workarounds | Reuse an output on the next dispatch and detect stale CPU reads |

The original cold and warm times cannot identify a compiler pass. For a useful comparison time import, optimization, native generation, pipeline creation, cache lookup, submission and completion separately. Record the cache key and trial state. [Vulkan pipeline creation feedback](https://docs.vulkan.org/refpages/latest/refpages/source/VkPipelineCreationFeedback.html) is useful only when the valid bit is set. Keep driver/ABI revision, GPU identity, shader, entry point, specialization, layout and compilation policy in the appropriate cache keys.

### Background reading

- Cooper, Harvey and Kennedy, [A Simple, Fast Dominance Algorithm](https://www.cs.tufts.edu/~nr/cs257/archive/keith-cooper/dom06.pdf). Follow the fixed-point computation of immediate dominators.
- Poletto and Sarkar, [Linear Scan Register Allocation](https://condor.depaul.edu/dmumaugh/readings/handouts/CSC548/toplas99.pdf). Compare interval endpoints with the allocation loop here.
- [Mesa NIR documentation](https://docs.mesa3d.org/nir/index.html) and the [toolkit standard library](../../../packages/toolkit/src/std/). Compare the assumptions of each pass before sharing it.
