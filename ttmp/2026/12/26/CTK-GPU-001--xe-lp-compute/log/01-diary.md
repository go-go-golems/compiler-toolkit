---
Title: Xe-LP compiler work log
Ticket: CTK-GPU-001
DocType: log
Status: active
---

# Implementation notes

> ok, and then study mesa's source code and NIR and Intel form and all the compiler optimizations and lowering analysis and all that and their fundamental and CS theory and then port them to github.com/go-go-golems/compiler-toolkit and have that be our compiler

Started from 658cdd1bbe8206438525c3fec8d94cb762dc866f. Inspected Mesa 25.3.0. Chose one straight-line compute profile and kept the effect boundary explicit. The target is Xe-LP. The branch leaves every existing compiler in place.

The initial partial workspace had no cached types ("npm install --offline" reported ENOTCACHED). The complete signed source tree matched the upstream tree and npm ci --ignore-scripts succeeded. The ticket was written manually because docmgr was unavailable. The command "npm run -s gate -- hosts" failed with "Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf". No full local suite or CI rerun.

## Implementation and checks

Commit 6d67e3b27b1700a1f33cc2525f79d00a1986a583 introduced the shader application, focused tests, lock entries and suite declarations. The following documentation commit adds the source study, pass catalogue, example commands and OS contract.

- The first type check of select.ts reported TS2345, "Argument of type 'number | null' is not assignable to parameter of type 'number'." The depth table now keys by SSA object, including parameters. The final command `npm run -s check -w apps/shader` passed.
- From apps/shader, ran named selections with `node --conditions=ctk-source --test --test-name-pattern='Xe-LP' test/compute.test.ts`, then `--test-name-pattern='descriptor|arithmetic|seeded|known bits'` after the packet change. A run piped through head closed stdout early and reported "Error: write EPIPE". Repeating the focused command without that pipe passed. The seeded test uses 36 DAGs and 40 words each. Named selections "map profile" and "direct source" passed in test/profile.test.ts. The CLI example also ran with TK_CHECKS=1. No full workspace suite was run.
- `sh examples/verify.sh` passed with glslang, SPIRV-Tools, Intel IGA 1.1.0 and Mesa lavapipe 25.0.7 (LLVM 19.1.7). The C reference verified 256 outputs for glslang's shader and each of the three paths through the toolkit. IGA disassembled and reassembled the outputs. The example produced 224 bytes with three temporary registers at peak. Binary identity is not a gate.
- Called examples/webgpu.mjs verify with Dawn (webgpu 0.6.2, Vulkan backend, same software adapter) on WGSL from the GLSL, WGSL and glslang SPIR-V inputs. All returned 256. These are separate API paths on one software implementation. No physical GPU ran this workload.
- `npm run -s plans:update -w tools/gate` recorded 19 cases and 201 families. `npm run -s gate -- plan test --base 658cdd1bbe8206438525c3fec8d94cb762dc866f` selected shader tests on both architectures. `npm run -s gate -- test --base 658cdd1bbe8206438525c3fec8d94cb762dc866f --suites test/apps/shader,typecheck/apps/shader` stopped at the same SSH configuration error. No shared verdict or hardware result is claimed.

## Pipeline and thread payload

- Added the `xelpLanes` graph stage. Existing loaders can supply eight dwords in r1 and use a one-GRF cross-thread descriptor. A host simulation handled the identity program for eight and sixteen words. The first 256-word experiment reported "an order of numbers that is not known, 0x532" for the alternate halfword region of integer MUL. Selection now uses a shift and an add for a factor of `2^k + 1`. The same simulator returned all 256 reference words, unchanged inputs and intact trailing guards. No change to the simulator. The normal multiply path still needs device coverage.
- Added `MapLayout` and whole-vector GlobalInvocationId loads followed by component extraction. A synthetic renamed, remapped module passed `spirv-as` and `spirv-val --target-env vulkan1.1`. It also produced the expected native simulation results. It is a constructed test case, not a capture of the Dawn pipeline.
- Repeated the shader type check, focused tests matching "pipeline layout|map profile" and "arithmetic|descriptor|seeded|known bits", and the gate plan fixture update. IGA decoded and reassembled both final examples, 224 and 208 bytes. Checked the generated Dawn resolver header with `cc -std=c11 -Wall -Wextra -Werror` and fake function resolvers. The C harness observed 4, 23 and 122 lookups and detected a missing final sparse-image query. Mocked browser queue tests covered success, missing adapter or API, corrupt data, unmap and destroy. No browser port, real driver, full local suite or hardware run.
