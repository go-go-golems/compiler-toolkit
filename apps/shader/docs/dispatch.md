# Xe-LP launch contract

**Hardware validation pending.** The native program, interface descriptor and two command fragments are experimental. They cannot be submitted as a standalone batch. No existing OS loader or queue has been changed. Treat the bytes as compiler output for inspection until the assumptions below have been checked against the target OS and a known-good launch.

## Target and address spaces

[Intel lists the Core i3-1315U](https://www.intel.com/content/www/us/en/products/sku/232136/intel-core-i31315u-processor-10m-cache-up-to-4-50-ghz/specifications.html) with device ID 0xA7A9, 64 EUs and 1.25 GHz maximum dynamic graphics frequency. Confirm the actual PCI vendor, device, revision, available topology and workarounds on the machine. Mesa's [RPL-P device description](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/dev/intel_device_info.c#L1017) selects GFX12. IGA calls this encoding `12p1`. This workspace targets Xe-LP, Gen12.0. It has no fallback for 12.5, Xe2 or another ISA.

`dispatch(words, kernelOffset, tableOffset, descriptorOffset = 0)` returns little-endian byte arrays and dimensions. All offsets are **bytes**. Each is relative to a different installed base. A host pointer is never a valid substitute.

| Field | Meaning | Constraint in this implementation |
| --- | --- | --- |
| `words` | Number of elements in each array | Multiple of 8, 8 to 524280 inclusive |
| `kernelOffset` | Kernel entry relative to instruction state base | Unsigned 48-bit, aligned to 64 |
| `tableOffset` | Binding table relative to surface state base | Unsigned 16-bit, aligned to 32 |
| `descriptorOffset` | Interface descriptor relative to dynamic state base | Unsigned 32-bit, aligned to 32, room for 32 bytes |
| `bytesPerBinding` | Minimum accessible bytes for each of two disjoint views | `4 * words` |
| `groups` | X group count with Y and Z equal to one | `words / 8` |

The CLI emits illustrative offsets of zero. The OS allocator determines actual placements. Install the native kernel in GPU-visible instruction memory with required padding, executable permissions and visibility. Install two raw buffer surface states and corresponding binding table entries. BTI 0 is input. BTI 1 is output. Surface state layout, bounds, cache policy and addresses are the OS driver's responsibility. The register allocator never receives a host or GPU pointer.

## Choose one thread payload

The default `graph.get('xelp')` constructs its own lane IDs and pairs with `dispatch(...)`. It requires no cross-thread constants. An existing compute loader can instead supply eight lane IDs in r1 alongside the group ID in r0.1.

```js
const target = graph.get('xelpLanes');
const packets = target.dispatch(256, kernelOffset, tableOffset, descriptorOffset);
```

Use `target.code` with `packets.descriptor`. In this mode descriptor dword 7 is 1, the cross-thread read length in GRFs. Provide `target.curbe`, a 64-byte constant buffer holding eight little-endian u32 values 0 through 7 followed by 32 padding bytes. Reserve space for both GRFs in the front end, load the constant buffer with MEDIA_CURBE_LOAD before descriptor load and dispatch, and expose only the first GRF to the thread. The kernel adds the group base to r1 in place, omitting the packed lane move. The example shrinks from 224 to 208 bytes. Supplying its code without the matching payload leaves the indices undefined.

A loader that already constructs this state needs just the code and the binding contract. Compare its emitted state with the packets instead of inserting duplicate commands. A host API that counts invocations takes 256 for the example. The walker takes 32 groups. Keep both views disjoint and avoid extra per-thread arguments.

## Why these packets?

[The Mesa command path](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/vulkan/genX_cmd_compute.c#L129) separates older media packets and GPGPU_WALKER from the compute walker used on newer chips. The [Gen12 schema](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/genxml/gen120.xml#L48) inherits packet definitions through several earlier generations.

| Output | What it contributes |
| --- | --- |
| `descriptor` | 32-byte INTERFACE_DESCRIPTOR_DATA. Kernel entry, two binding table entries, one thread, zero or one cross-thread GRF, no sampler or SLM, no barrier. Mid-thread preemption is disabled following [ANV's state setup](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/vulkan/genX_shader.c#L1250). |
| `load` | 16-byte [MEDIA_INTERFACE_DESCRIPTOR_LOAD](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/genxml/gen60.xml) loading slot zero. |
| `walker` | 60-byte [GPGPU_WALKER](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/genxml/gen80.xml#L1514) with right mask 0xff and bottom mask 0xffffffff followed by an 8-byte [MEDIA_STATE_FLUSH](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/genxml/gen110.xml#L1849). |

The surrounding engine context must configure pipeline selection, base addresses, MEDIA_VFE_STATE, relevant stalls, caches, workarounds and state lifetimes. It must provide batch termination, queue submission and completion, bounded waits and recovery. MEDIA_STATE_FLUSH alone does not establish CPU visibility of the stores. A shared DRAM allocation still requires the correct cache policy, ordering and synchronization.

## What the 224-byte example does

1. Load a packed lane sequence into r3. Broadcast group X from r0.1 and shift left by three. Add the lane to get global X in r1. Shift left twice for the byte offset in r2.
2. Send one SIMD8 channel to HDC1 with descriptor `0x02106e00`. Receive one GRF in r4. Wait on SBID 0 destination before consuming the result.
3. Execute the scheduled arithmetic in r5 through r111. The example needs three temporary registers at peak. Reserved registers are excluded from that number.
4. Issue the split HDC1 write with descriptor `0x02026e01` and extended descriptor `0x40`. Its two payloads are the address and result. Copy r0 to r127 using an unmasked move and send an unmasked EOT to the thread spawner. The [termination routine](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_shader.cpp#L350) documents the high-register restriction and generation split.

Inspect `brw_eu_inst.h` for split [descriptor fields](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_eu_inst.h#L754), `brw_eu.h` for [untyped surface control](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_eu.h#L570), and `brw_eu_defines.h` for [SWSB encoding](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-25.3.0/src/intel/compiler/brw/brw_eu_defines.h#L1032). The compiler uses a conservative fixed schedule for one read and one write. Adding a second outstanding operation needs fresh dependency analysis.

## First hardware experiment

Use a known-good isolated compute context and a working timeout/reset path. Preserve the working loader and compare the descriptor, payload, surface format, command sequence and synchronization before changing the kernel. Start with an identity map over eight words, then sixteen, then the arithmetic example over 256. Fill the output and surrounding guard words with sentinels. Require completion, correct values, unchanged input and intact guards. A second launch with different inputs can expose stale data. A hang, fault or mismatch is a failed experiment. Save the batch, register state and shader disassembly for diagnosis.

The two software oracles test the algorithm. IGA tests syntactic decodability. The test byte reader checks part of the machine semantics. None of them checks real stepping workarounds, hazard timing, state placement or host synchronization.
