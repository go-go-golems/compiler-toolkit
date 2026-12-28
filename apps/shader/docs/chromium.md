# Taking a compute shader from Blink to an independent Vulkan driver

This is a design for a trusted development build. It pins [Chromium 122.0.6261.171](https://github.com/chromium/chromium/blob/122.0.6261.171/DEPS#L426), [Dawn 6a6719e](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/) and the matching [WebGPU CTS revision](https://github.com/chromium/chromium/blob/122.0.6261.171/DEPS#L1845-L1846). Newer Dawn releases have different APIs. The browser port and Vulkan driver are external work. The two diagnostics below run without changing the compiler.

Let Blink expose WebGPU, Dawn implement the API and Tint translate WGSL into SPIR-V. Implement the Vulkan driver, including its shader compiler, and the OS queue underneath it. This path needs neither an OpenGL translation layer nor a Mesa runtime. Reject unsupported shaders with actionable diagnostics. A browser cannot treat missing core WebGPU behavior as an optional feature.

## Find the first missing driver operation

Supply the driver's `vkGetInstanceProcAddr` to the backend. Adapt both [library selection](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/BackendVk.cpp#340) and [global function loading](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/VulkanFunctions.cpp#91). Retain the separate instance and device resolvers. Trace the name, lookup scope and result. Resolving names alone establishes no behavioral support.

From `apps/shader` generate a header from the pristine pinned Dawn source before editing the loader. The generator checks the source digest and requires only Node.

```sh
node examples/dawn-procs.mjs /path/to/dawn > dawn-check.h
```

Include it after `<vulkan/vulkan.h>`. Call the following checks separately as real handles become available. Supply a non-null resolver and a callback of type `void missing(const char *name)` or pass NULL for the callback. Each check returns a count of missing addresses. The header itself neither creates objects nor calls the resolved procedures.

| Phase | Example call | Names |
| --- | --- | ---: |
| Before instance creation | `ctk_dawn_global(vkGetInstanceProcAddr, missing)` | 4 |
| Instance available | `ctk_dawn_instance(vkGetInstanceProcAddr, instance, missing)` | 23 |
| Logical device available | `ctk_dawn_device(vkGetDeviceProcAddr, device, missing)` | 122 |

These **149 lookups** assume a Vulkan 1.1 instance and physical device, no optional extensions, no presentation surface and no debug utilities. The bootstrap function `vkGetInstanceProcAddr` is supplied separately. [Global discovery](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/VulkanInfo.cpp#85) needs `vkEnumerateInstanceVersion` to report at least 1.1. [Promotion](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/VulkanExtensions.cpp#156) activates three [device queries](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/VulkanFunctions.cpp#388) even when no extension string requests them. They are `vkGetBufferMemoryRequirements2`, `vkGetImageMemoryRequirements2` and `vkGetImageSparseMemoryRequirements2`. Extension choices can add lookups. A count of names used at call sites measures something different. A Vulkan conformance claim requires the complete applicable specification.

## Get an honest adapter

Build [Dawn Native with Vulkan](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/BUILD.gn#747), its generated headers, procs, validation and dependency targets, plus the Tint WGSL reader and SPIR-V writer. Preserve the same defines across callers and library. For a frozen Ninja build, generate a repeatable overlay from the pinned build graph in an isolated output directory. A new preprocessor define alone leaves missing objects. Run a native instance, adapter and device request against the intended driver before bringing up the browser.

Inspect each real refusal. Important conditions for this revision include the following.

- [Device features](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/PhysicalDeviceVk.cpp#175) include robust buffer access, BC compression or both ETC2 and ASTC LDR, depth bias clamp, fragment stores and atomics, full 32-bit draw indices, cube arrays, independent blending and sample-rate shading. A [single queue family](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/DeviceVk.cpp#499) must support both compute and graphics.
- [Core limits](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/Limits.cpp#42) include a 256 MiB buffer, 128 MiB storage binding, 16 KiB workgroup storage and 256 invocations per workgroup. Check [color and depth sample counts](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/PhysicalDeviceVk.cpp#535) for 1× and 4×. Prove the allocation and address mapping work, including large buffers backed by scattered pages.
- The [allocator](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/ResourceMemoryAllocatorVk.cpp#276) expects host-visible coherent memory for mappable resources. Implement initialization, range checks, hazard tracking, completion, cache visibility, reclamation after last use and device loss. Advertising a feature commits the implementation to its semantics.

## Connect the browser

1. Implement [the async provider](https://github.com/chromium/chromium/blob/122.0.6261.171/third_party/blink/public/platform/platform.h#L492), [WebGPUInterface and APIChannel](https://github.com/chromium/chromium/blob/122.0.6261.171/gpu/command_buffer/client/webgpu_interface.h#L38-L90). The channel owns a native instance. Return its `Get()` handle and [native proc table](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/include/dawn/native/DawnNative.h#186) as a pair. Preserve sequence binding, execution context identity, flush coalescing, disconnect and lifetime through outstanding callbacks. Audit [WGSL feature enumeration](https://github.com/chromium/chromium/blob/122.0.6261.171/third_party/blink/renderer/platform/graphics/gpu/dawn_control_client_holder.cc#L140-L205) separately. The wire helper cannot enumerate features on native handles.
2. Preserve a secure origin and a fail-closed admission policy. [CheckContextProvider](https://github.com/chromium/chromium/blob/122.0.6261.171/third_party/blink/renderer/modules/webgpu/gpu.cc#L243-L265) starts blocked and performs a synchronous browser-process query. Use a local policy when that service cannot run. A direct proc table bypasses [decoder policies](https://github.com/chromium/chromium/blob/122.0.6261.171/gpu/command_buffer/service/webgpu_decoder_impl.cc#L1380-L1415) and renderer isolation. Enforce WGSL-only web input, validation, initialization, robustness and resource limits. Restrict this experiment to trusted pages. Untrusted content needs an independently enforced process and GPU memory boundary, watchdog, recovery and maintained browser security updates.
3. Drive [instanceProcessEvents](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/Instance.cpp#540) on the owner sequence while work is outstanding. It ticks devices and delivers completions. Handle immediate callbacks too. Test loss during map, navigation, cancellation, pending promises, detached mapped ranges and worker teardown. Avoid blocking the sequence that must deliver the callback.

On a secure local test page served from `apps/shader`, use the browser console.

```js
const { probe } = await import('./examples/probe.mjs');
await probe(navigator.gpu); // 4
```

The [probe](../examples/probe.mjs) logs the last attempted step. It requests an adapter and device, writes four distinct words, copies, submits, maps and checks every word. It submits no user shader. If it stops at `mapAsync`, check the submission fence, the event pump and the script callback queue separately. Use an external timeout for a blocked browser thread.

## Feed the compiler real pipeline inputs

Run [the arithmetic example](../examples/webgpu.mjs) next. Capture the exact bytes at `vkCreateShaderModule`, then associate them with the pipeline stage, entry point, specialization data, push constants and descriptor layout at pipeline creation. At dispatch, record bound ranges and dynamic offsets. [Tint's backend](https://dawn.googlesource.com/dawn/+/6a6719ee09f1078356fdd31c69061e07b5c61c2d/src/dawn/native/vulkan/ShaderModuleVk.cpp#289) can remap bindings, rename the entry point and add safety operations. Keep the original WGSL and a CPU result with that capture. Preserve bounds checks, zero initialization and the semantics of out-of-range accesses.

The [importer](../src/read.ts) accepts one narrow SPIR-V 1.3 map. It cannot yet compile general Tint output. The next compiler work includes typed vector and pointer operations, runtime array lengths, robust indexed loads and stores, structured control flow with divergent masks, barriers, atomics, floating point, sampling and derivatives. Add stage payloads, vertex outputs and interpolation, render target writes, register spilling and dependency tracking. Validate generated machine code and resource bounds independently before submission. See [the compiler study](mesa.md) and [native launch contract](dispatch.md).

## Present and test

An offscreen render target can exercise a render pass, attachments, pipeline state, vertex and fragment shaders and draw commands independently of presentation. For the first canvas, give the platform ownership of the texture, resolve if necessary, copy into a mappable buffer with rows padded to 256 bytes and publish the completed frame asynchronously. Handle RGBA/BGRA, color space, alpha, resizing, frame expiry and invalidation. Track texture lifetime through completion. [Acquisition](https://github.com/chromium/chromium/blob/122.0.6261.171/third_party/blink/renderer/modules/webgpu/gpu_canvas_context.cc#L579), [front-buffer painting](https://github.com/chromium/chromium/blob/122.0.6261.171/third_party/blink/renderer/modules/webgpu/gpu_canvas_context.cc#L159-L191), [compositing](https://github.com/chromium/chromium/blob/122.0.6261.171/third_party/blink/renderer/modules/webgpu/gpu_canvas_context.h#L80) and [mailbox copies](https://github.com/chromium/chromium/blob/122.0.6261.171/third_party/blink/renderer/modules/webgpu/gpu_canvas_context.cc#L713-L838) all need attention.

Then support compositor handoff with ownership fences, snapshots, external image and video uploads, workers and OffscreenCanvas. Test the matching [CTS](https://github.com/chromium/chromium/blob/122.0.6261.171/DEPS#L1845-L1846) in the actual browser. Record validation, shader execution, readback, rendering, loss and lifetime results separately. A triangle is one test of that contract.
