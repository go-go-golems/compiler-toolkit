# Programmable operating systems

What does a program bring with it when it moves? What authority does a receiver get from a message? Here each system can choose its own answer and test it against the compiler in this checkout.

Use Node 24 and run `npm ci` once at the repository root. Run the following commands there. Open the HTML builds directly in Chrome. Seed also requires a freestanding i386 toolchain and QEMU as described below.

| Project | Build | Open under os/ |
| --- | --- | --- |
| [Courier](courier/README.md) | `npm run -s courier -w os/courier -- run examples/wc.wat --file /home/ada/log.txt=examples/log.txt` | Terminal, native and WebAssembly workers |
| [Glass](glass/README.md) | `npm run build -w os/glass` | `glass/dist/glass.html` |
| [Programmable Operating Systems](textbook/README.md) | `npm run build -w os/textbook` | `textbook/dist/index.html` |
| [Pulse DSP workbench](pulse/README.md) | `npm run build -w os/pulse` | `pulse/dist/pulse.html` |
| [PatchOS service desktop](pulse/os/README.md) | `npm run os -w os/pulse` | `pulse/dist/patchos.html` |
| [PatchOS workstation](pulse/WORKSTATION.md) | `npm run workstation -w os/pulse` | `pulse/workstation/dist/patchos.html` |

## Run the research experiments

Each row links to a guide that introduces the mechanism and a report with the measured result. Run the commands from the repository root.

| System | Command | Observe | Reading |
| --- | --- | --- | --- |
| [Keys](keys/README.md) | `npm run demo -w os/keys` | A resumed receiver reads 42 or loses access, depending on revocation order. | [Guide](../ttmp/2026/12/19/CTK-OS-006--keys-delegating-and-revoking-authority-between-compiled-processes/design-doc/01-keys-intern-guide.md) · [Report](../ttmp/2026/12/19/CTK-OS-006--keys-delegating-and-revoking-authority-between-compiled-processes/reference/01-keys-project-report.md) |
| [Continuum](continuum/README.md) | `npm run demo -w os/continuum` | A fresh host recovers an interrupted delivery and finishes with 12. | [Guide](../ttmp/2026/12/19/CTK-OS-007--continuum-restarting-a-compiled-process-at-a-pending-message/design-doc/01-continuum-intern-guide.md) · [Report](../ttmp/2026/12/19/CTK-OS-007--continuum-restarting-a-compiled-process-at-a-pending-message/reference/01-continuum-project-report.md) |
| [Garden](garden/README.md) | `npm run demo -w os/garden` | Replace a compiled quota policy on a running endpoint. | [Guide](../ttmp/2026/12/19/CTK-OS-008--garden-installing-compiled-policies-in-a-running-service/design-doc/01-garden-intern-guide.md) · [Report](../ttmp/2026/12/19/CTK-OS-008--garden-installing-compiled-policies-in-a-running-service/reference/01-garden-project-report.md) |
| [PatchOS](pulse/WORKSTATION.md#draft-and-proof) | `npm run workstation -w os/pulse` | Open the workstation and share a saved revision from Draft to Proof. Revoke and refresh. | [Guide](../ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/design-doc/01-patchos-intern-guide.md) · [Report](../ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/reference/01-patchos-project-report.md) |
| [Seed](seed/README.md) | `make -C os/seed run` | The freestanding i386 kernel reports six operations and SEED PASS over serial in QEMU. | [Guide](../ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel/design-doc/01-seed-intern-guide.md) · [Report](../ttmp/2026/12/19/CTK-OS-010--seed-booting-a-freestanding-capability-kernel/reference/01-seed-project-report.md) |
| [Postbox](postbox/README.md) | `npm run demo -w os/postbox` | Compile File and inspect four framed calls followed by two distinct refusals. | [Guide](../ttmp/2026/12/19/CTK-OS-011--postbox-compiling-stateful-service-protocols-for-message-passing/design-doc/01-postbox-intern-guide.md) · [Report](../ttmp/2026/12/19/CTK-OS-011--postbox-compiling-stateful-service-protocols-for-message-passing/reference/01-postbox-project-report.md) |

[Courier](courier/README.md) runs from the command line. It stops a compiled program and continues it on another machine: `npm run courier -w os/courier`.

Start with [message passing](textbook/chapters/08-ipc.md) and [capabilities](textbook/chapters/10-capabilities.md). Compare the teaching kernel's [handle tables](textbook/lib/os5.js) with [PatchOS grants](pulse/os/kernel.ts). Try revoking a parent grant while a reply is pending. Then follow [mobile processes](textbook/chapters/17-mobile.md) and [migration](textbook/chapters/18-migration.md) to see which state and authority travel separately.

The browser hosts trusted application code. Use a separate browser profile when trying desktop examples. The offline pages do not provision hosted storage or model services.

## Adding a system

Give each independent prototype or full implementation a private workspace directly under `os/`. Explain its execution model, trust boundary, build and observable behavior. Declare the workspace dependencies it uses and select `ctk-source`. Keep experiments beside their clients until multiple systems need the same mechanism. Register behavioral checks with the gate and plan a checkpoint against your branch base. Include any Markdown or example files read by tests.

Pulse includes the workbench and roadmap from [wesen/2026-12-13--pulse-ir at fa05ab8](https://github.com/wesen/2026-12-13--pulse-ir/tree/fa05ab839fa615759c05a8ef2ce09248c4288956). Old research links point to that revision. The JS browser API comes from `@go-go-golems/ctk-js/browser`. The hosted compiler also uses private JS lowering internals in [ctk-js-wasm](pulse/ctk-js-wasm), so review it when changing those internals.
