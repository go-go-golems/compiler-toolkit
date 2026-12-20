# Programmable operating systems

What does a program bring with it when it moves? What authority does a receiver get from a message? Here each system can choose its own answer and test it against the compiler in this checkout.

Use Node 24 and run `npm ci` once at the repository root. Run the following commands there. Open the resulting HTML files directly in Chrome.

| Project | Build | Open under os/ |
| --- | --- | --- |
| [Courier](courier/README.md) | `npm run -s courier -w os/courier -- run examples/wc.wat --file /home/ada/log.txt=examples/log.txt` | Terminal, native and WebAssembly workers |
| [Glass](glass/README.md) | `npm run build -w os/glass` | `glass/dist/glass.html` |
| [Programmable Operating Systems](textbook/README.md) | `npm run build -w os/textbook` | `textbook/dist/index.html` |
| [Pulse DSP workbench](pulse/README.md) | `npm run build -w os/pulse` | `pulse/dist/pulse.html` |
| [PatchOS service desktop](pulse/os/README.md) | `npm run os -w os/pulse` | `pulse/dist/patchos.html` |
| [PatchOS workstation](pulse/WORKSTATION.md) | `npm run workstation -w os/pulse` | `pulse/workstation/dist/patchos.html` |

[Courier](courier/README.md) runs from the command line. It stops a compiled program and continues it on another machine: `npm run courier -w os/courier`.

Start with [message passing](textbook/chapters/08-ipc.md) and [capabilities](textbook/chapters/10-capabilities.md). Compare the teaching kernel's [handle tables](textbook/lib/os5.js) with [PatchOS grants](pulse/os/kernel.ts). Try revoking a parent grant while a reply is pending. Then follow [mobile processes](textbook/chapters/17-mobile.md) and [migration](textbook/chapters/18-migration.md) to see which state and authority travel separately.

The browser hosts trusted application code. Use a separate browser profile when trying desktop examples. The offline pages do not provision hosted storage or model services.

## Adding a system

Give each independent prototype or full implementation a private workspace directly under `os/`. Explain its execution model, trust boundary, build and observable behavior. Declare the workspace dependencies it uses and select `ctk-source`. Keep experiments beside their clients until multiple systems need the same mechanism. Register behavioral checks with the gate and plan a checkpoint against your branch base. Include any Markdown or example files read by tests.

Pulse includes the workbench and roadmap from [wesen/2026-12-13--pulse-ir at fa05ab8](https://github.com/wesen/2026-12-13--pulse-ir/tree/fa05ab839fa615759c05a8ef2ce09248c4288956). Old research links point to that revision. The JS browser API comes from `@go-go-golems/ctk-js/browser`. The hosted compiler also uses private JS lowering internals in [ctk-js-wasm](pulse/ctk-js-wasm), so review it when changing those internals.
