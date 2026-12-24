# PatchOS and Pulse

PatchOS is a programmable desktop that runs in a browser. You can open a synthesizer, edit its application code, inspect the instructions a window is running, and trace a request from that window to an audio service. The desktop, compiler workers and audio processor fit in one offline HTML file.

[Roadmap](ROADMAP.md) · [Application examples](workstation/apps/examples.ts) · [How JSX reaches the UI server](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-022--executable-ctk-javascript-windows-for-patchos/design-doc/01-compiling-and-mounting-react-applications-through-ctk.md) · [Pulse audio guide](README.md)

![Synth Studio running in the PatchOS workstation](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-022--executable-ctk-javascript-windows-for-patchos/sources/screenshots/022-studio.png)

## Run the workstation

[Open PatchOS on Slop](https://site.slop.yolo.scapegoat.dev/patchos/). Guest access is enabled. Files and installed applications live in the browser at this origin. Use **Settings → Export workspace** to move them between deployments.

Use Node 24 and npm from the compiler-toolkit root.

```sh
npm ci
cd os/pulse
npm run workstation
```

Open `os/pulse/workstation/dist/patchos.html` in Chrome. The installed page runs locally. Choose **Play** inside Synth Studio to start audio. Use only trusted application code. JavaScript components execute in the desktop's React environment and can use host objects.

There are three builds. Commands below run in `os/pulse/`. The two desktop files have the same name in different directories.

| Build | Command | Output |
| --- | --- | --- |
| Current PatchOS workstation | `npm run workstation` | `workstation/dist/patchos.html` |
| Pulse audio compiler and workbench | `npm run build` | `dist/pulse.html` |
| Earlier PatchOS service desktop | `npm run os` | `dist/patchos.html` |

For a cloud update, run `npm run workstation` in `os/pulse/`, then `slop --server yolo push dist/workstation-slop --store patchos-app`. The existing `patchos` instance serves that app on Slop's static host. Run `slop --server yolo app status patchos` to check the active snapshot. The hosted folder contains only the manifest and the standalone HTML.

## Program a service

Open [Service Lab on the tailnet](https://apps.slop.f.scapegoat.dev/patchos) by choosing **Service Lab** in the left sidebar. Select **scheduler → Weighted priority** and click **Simulate**. Change **Cost weight** to zero and simulate again. The order changes from mix first to render first without compiling a second build. **Explore** opens the compiled selector in Compiler Explorer. In the local build, the simulation plan reports the selector's Wasm bytes and entries. The audio service has its own DSP compiler.

Choose **Install…** to review the dispatch order and interval. **Runtime** shows dispatches as they occur. **Replace…** reviews a new plan, and **Unload** stops the current instance. For audio, choose **synth**, simulate the note list and approve playback. Refresh the runtime view for worklet blocks. Closing the window releases its installations.

CTK applications can declare `.use(PatchSDK.serviceAccess)` on their app builder. Coding Agent exposes the same client inside the one `eval` tool. Application and agent windows have separate program instances. The following eval body only simulates.

```js
const s = await os.service("scheduler")
const p = s.program("policy")
const build = await p.source("order", { by:"cost", direction:"asc" }).compile()
if (!build.ok) return build.diagnostics()
return (await build.simulate(s.examples()[0].input)).plan
```

[SDK examples](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-032--programmable-services-and-reflective-agent-sdk/reference/02-service-sdk-examples.md) · [Implementation guide](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-032--programmable-services-and-reflective-agent-sdk/design-doc/01-programming-patchos-services-from-applications-and-agents.md) · [Diary](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-032--programmable-services-and-reflective-agent-sdk/reference/01-implementation-diary.md)

![Weighted scheduling policy and simulated task order](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-032--programmable-services-and-reflective-agent-sdk/sources/screenshots/weighted.png)

## Try the Coding Agent

Run `npm run workstation` in `os/pulse/`. The same build produces the standalone file above, a static release and a **live Slop application** in `dist/workstation-live/`. Open **Coding Agent** in any new build to read the selected project, browse its CTK instructions, preview it or open a separate App Studio draft. Sending messages and saving server copies require the live application and a signed-in account.

1. On the live host, start a thread with **Coding · ask first** and select **Counter**. Choose a model offered by your account. **Chat only** starts a conversation with no tools.
2. Ask “Make Increment add two and propose a preview.” The app sends the project name and ID with the prompt. **Include app.js** sends that file too. Each **Allow once** lets the displayed JavaScript read the selected project and return its result to the model. **Decline** skips that step.
3. Inspect **Diff**, click a request number to trace the build, then choose **Preview**. Review the desktop permission prompt before launching. A preview runs trusted JavaScript on the desktop. Click **Increment** and compare the result with the original.
4. Ask for another change in the same thread to continue editing the draft. **Source** shows the proposed code, **Diff** compares it with your starting project, and **Bytecode** shows the original until installation.
5. Choose **Apply & Install** and confirm **Install and launch**. PatchOS rebuilds the proposal, installs it under its package ID in this browser workspace and opens the updated version. Existing windows keep their running code. Cancelling keeps the proposal available.

**Discard** drops the draft. **Open Studio** saves a separate local copy for editing. Use it before switching projects, switching threads or reloading if you want to keep an uninstalled proposal. Slop retains conversation text across reloads.

![Counter review showing the cumulative diff and Apply & Install action](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-030--a-coding-agent-with-one-eval-tool-for-patchos/sources/screenshots/apply.png)

On a local Slop development server with `--llm fake`, plain text produces an echo. Select Counter and paste this deterministic message to exercise approval, compilation and preview without spending provider tokens.

```text
/tool eval {"code":"const p = await os.apps.open('local.counter'); p.file('app.js').edit('n + 1','n + 2'); const build = await p.build(); return build.preview()"}
```

### Update the live deployment on f

Open [PatchOS on the tailnet](https://apps.slop.f.scapegoat.dev/patchos). Guests can browse and compile. Members can save projects. Model calls currently require an admin account. The `patchos` instance owns project data and identifies the app in conversation history. Its code comes from the `patchos-live` app store. To update only that code, run these commands from `os/pulse/`.

```sh
npm run workstation
slop --server f push dist/workstation-live --store patchos-live
slop --server f app status patchos
```

The live manifest requests `sample` and `agent`. The app policy and the server's spending policy must both permit a call. Check `slop help llm-access` for details. The fake-provider scripts in the tickets use a separate disposable server on port 18328. Run them only against that test fixture.

Old localhost bookmarks redirect to HTTPS. The new browser origin has separate local storage. To move browser-only files and installed packages use **Settings → Export workspace** in the original open desktop and import the archive on the destination.

### Call the host from another package

[Score Notes](workstation/apps/ScoreNotes.jsx) saves the original Synth Studio project under the visitor's account. Its editable excerpt selects text for a one-shot model call. Declare the methods on your builder and use those aliases inside a component.

```js
// In app.js, continue this builder with your window and component.
const program = PatchSDK.app("local.example")
  .require("backend", { iface:"actor/1", source:"builtin:actor", rights:["listProjects"] })
  .require("llm", { iface:"llm/1", source:"builtin:llm", rights:["limits","generate"] })

// In your component module, call this function from a user action.
async function describe(os, excerpt) {
  const projects = await os.call("backend", "listProjects", {})
  const limits = await os.call("llm", "limits", {})
  if (!limits.available) return { projects, text: "Model unavailable" }
  const { text } = await os.call("llm", "generate", {
    prompt: "Describe this rhythm",
    context: excerpt,
  })
  return { projects, text }
}
```

New actor methods need both a [server action](workstation/live/actor.js) and an explicit [service registration](workstation/slop.ts). Read [the conversation service](workstation/agent.ts) for streaming and cancellation and [the tool manual](workstation/coding.ts) for the project API.

## Follow one program

1. Launch **Counter** twice. Increment one window and check the other. Each mount has its own component state.
2. Choose **View source and IR** in the first window's title bar. In **Bytecode**, select `onClick#2`. The JSX strip shows the Increment handler. Follow **→ @f0** to its updater and **← @onClick#2** back to the instruction that creates it.
3. Open **System Inspector** and enable **Capture bodies** before launching **Inventory**. Save the inventory, load it again and inspect the storage requests. Body capture can reveal application data.
4. Open **App Studio**, select **Counter**, edit the button text and choose **Build & verify**. Compare **Package IR** with the source. **Install** registers the result. The separate **Counter · View IR** example shows the declarative UI path.

In the [bytecode listing](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-023--run-multi-file-ctk-javascript-apps-and-inspect-async-service-calls/sources/screenshots/counter-bytecode.png), click **L9** for the original JSX or the blue **@10** to see the translated operations. Gray offsets have no corresponding ign operation. In [ign IR](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-023--run-multi-file-ctk-javascript-apps-and-inspect-async-service-calls/sources/screenshots/counter-ign.png), select `%6 = call`. Its inputs include the state setter, the receiver and the updater. The return instruction uses the result. The count in the heading records function invocations in the selected window.

In **Package IR** and captured program bodies, use the same closure links. Line buttons display source inline. Expand **Constant pool** for the literal records, or select **YAML** for the complete envelope.

## Explore a compiler trace

In the locally built workstation, launch **Counter** and click **</>** on its title bar. In **System Inspector → Live UI**, choose **Explore ↗**. Select `onClick#2` and follow its closure link to the updater. Click the add in **ign IR**. **Why?** shows the inputs and uses. **Graph** shows possible control flow. Drag pane tabs or use **Inspect** to restore the default layout.

Select `f0` and click **Compiler**. Choose **Checked i32** and the **TJS / input** pass. Clicking `i32.add` selects the matching `add` in ign, the checked operation and the source line. **General** shows the body used for dynamic values. The download button saves the entire module. It needs its matching CTK host imports to run. **Timings** reports an instrumented replay of the module. **Changes** shows instrumentation or revision diffs.

![The updater from JSX through ign and TJS to the selected Wasm instruction](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-035--inspect-ctk-compiler-passes-and-measure-webassembly-execution/sources/screenshots/updater.png)

[Compiler intern guide](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-035--inspect-ctk-compiler-passes-and-measure-webassembly-execution/design-doc/01-from-ign-through-typed-javascript-and-mid-to-the-executed-webassembly-module.md) · [Browser results](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-035--inspect-ctk-compiler-passes-and-measure-webassembly-execution/sources/02-compare.json) · [Reproduction scripts](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-035--inspect-ctk-compiler-passes-and-measure-webassembly-execution/scripts)

Choose **Execution → Record**, click **Increment** in Counter, then **Stop** in the inspector. Click a function in **Runtime** to read the counts beside its instructions. **Refresh** takes a snapshot while recording. Recording uses general Wasm for per-operation counts. Timings include instrumentation and nested calls. Async waits are displayed separately. Request numbers open the existing request inspector. You can also explore a process from **Processes** or a paused source location from **Debug**.

In **App Studio**, build a CTK JavaScript project and click **Explore ↗**. **Changes** compares the input with the counter instrumentation pass. Rebuild a change to the same package and select **vs build** to compare revisions by text. **Coding Agent → Explore** rebuilds a proposed draft against the selected original. The existing eval tool can query the compiled draft too.

```js
const p = await os.apps.open()
const b = await p.build()
if (!b.ok) return b.diagnostic
const t = await p.trace("f0") // Counter updater
return { changes: t.changes, add: t.lines.find(l => l.text.includes(" = add ")) }
```

[Intern guide](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-031--compiler-explorer-for-patchos-developer-tools/design-doc/01-from-a-click-to-compiler-ir-and-back.md) · [Investigation diary](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-031--compiler-explorer-for-patchos-developer-tools/reference/01-implementation-diary.md)

![Counter update and recorded operations](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/13/PATCHOS-031--compiler-explorer-for-patchos-developer-tools/sources/screenshots/recording.png)

## Inspect the desktop applications

All launcher entries are packages. The [desktop applications](workstation/apps/desktop-apps.ts), including App Studio, System Inspector and IR Studio, run as CTK JavaScript. Art Tools demonstrates declarative View IR and supplies the Cross brush and Pictures pipeline. Open **Files → Documents → Welcome.md**. Select **View source and IR** on the Markdown window, then choose **Bytecode** or **ign IR**. Follow `save` in [Document.jsx](workstation/apps/Document.jsx) to its file service call. The same module runs Code Editor. React, CodeMirror and Markdown rendering are supplied by the host.

In **App Studio**, choose a project to edit its builder and named files. Select **App Studio** and change the caption in `labels.js`. Turn on **Live build** and choose **Preview** to open a separate copy. The **Bundled App Studio** launcher remains available after installing a replacement. Installing a replacement requires approval even when the ID matches a shipped tool. CTK-JS source and executables share the **2 MiB whole-package budget**. The [migration guide](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-024--migrate-workstation-applications-to-ctk-js/design-doc/01-moving-the-player-browser-and-document-tools-into-ctk-js-packages.md) explains request ownership and the difference between instruction bytes and executable JSON.

## Step through a background request

1. Open **System Inspector → Debug** and attach to **Picture Summary**. In **Terminal**, click **pictures**. The **Pictures · pipe** button runs the separate Art Tools pipeline.
2. Return to Inspector. Choose **Step** to cross the call to `files.list`. Check the rows in Locals. **Previous** and **Next** browse recorded statements. **Step** resumes the live async handler. A synchronous helper records its statements while it runs.
3. Select the request number to see the caller, root and parent. Under **Debug**, choose **Continue** or **Detach** to release the request. Closing the inspector also releases it.
4. Open **Processes** and restart Picture Summary. The old Terminal has a revoked grant. Open another Terminal to call the new process. The service outlives any one client.

![Debugger showing the source statement, request and locals](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-027--inspection-debugging-and-process-supervision/sources/screenshots/step.png)

The [server](workstation/apps/Pictures.js) exports a named async function. The [client](workstation/apps/Terminal.jsx) requires `service:pictures` with the `summarize` right. Both declare `.debug()` on their application builders. This enables statement checkpoints and shallow local snapshots. The debugger can pause at direct statements in block-bodied async functions. Synchronous renders, generators and nested control flow have no live stops. **Live UI → Activity** continues to work in ordinary builds. Its activation timings show elapsed active and suspended time, including any manual pauses.

To inspect audio compilation, enable **Capture bodies** before choosing **Compile & measure** in IR Studio. Filter Requests by `compiler.compile`, select the input and choose **Inspect Pulse ↗**. **Wasm** shows the listing and **Profile** instruments block counts over a one-second offline trial. Disable capture and clear bodies when finished.

## Trace an asynchronous application

Launch [Text Lens](workstation/apps/text-lens.ts), grant **Documents** access and search for `Paint` in Welcome.md. Refresh to request another directory listing. Under **System Inspector → Live UI → Text Lens → Activity**, click the root beside `storage.readText`. The filtered events include `storage.list` in the imported async generator. A line button opens the correct source file, a byte offset selects a bytecode instruction and a function opens its ign listing.

![Text Lens service activity](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-023--run-multi-file-ctk-javascript-apps-and-inspect-async-service-calls/sources/screenshots/activity.png)

The SDK accepts one JSX string or a package. Named files are relative to the package root. Static and dynamic imports resolve within the supplied files. The UI server supplies React and a window-specific `os`. The package entry can export a default component.

```js
const { app } = PatchSDK
publish(app("local.greeting").title("Greeting")
  .window("main", {title:"Greeting", width:380, height:240})
  .react("main", {
    entry: "main.jsx",
    files: {
      "main.jsx": 'import {name} from "./user.js"; export default function Greeting(){ return <h1>Hello {name}</h1> }',
      "user.js": 'export const name = "PatchOS"'
    }
  }).build())
```

Use **Requests → Trace root** on Inventory's `files.readText` request after Save and Load to see the separate resolve and read requests for one action. The [integration ticket](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PATCHOS-023--run-multi-file-ctk-javascript-apps-and-inspect-async-service-calls/index.md) includes the browser walkthrough. The submodule pins [`1a6f87b`](https://github.com/go-go-golems/compiler-toolkit/commit/1a6f87b) including [CTK PR #88](https://github.com/go-go-golems/compiler-toolkit/pull/88) and [CTK PR #87](https://github.com/go-go-golems/compiler-toolkit/pull/87). The built HTML runs independently.

## Who does the work?

```text
PatchSDK builder -> package with JSX and requested services
      compiler worker -> CTK bytecode and source positions
          ui.mount -> ign -> React component and handlers
                               |
                            os.call
                               |
                         service broker
                        /              \
                 file service       audio service
                                         |
                            Pulse -> Mid -> Wasm
                                         |
                                    AudioWorklet
```

The outer `publish` in [Counter](workstation/apps/examples.ts) returns a package to the author worker. The inner `publish(Counter)` registers a component when the UI server starts its executable. The [compiler worker](workstation/jsx.ts) transforms JSX, then the [program encoder](bytecode.ts) preserves the instructions and positions. The [React session](workstation/ReactSession.tsx) runs those instructions through the compiler toolkit's JavaScript host runtime. React owns rendering and hooks.

The [broker](os/kernel.ts) checks service permissions and records requests. [Pulse](pulse/src/ctk.mjs) compiles the signal processing code into WebAssembly. Changing a React control and executing the audio processor are separate operations. The standalone Pulse workbench exposes the audio graph, source origins, generated Wasm and profiling tools.

## Working on the project

- Start with [the roadmap](ROADMAP.md) for current capabilities and the next application milestones.
- Read [the desktop service](workstation/desktop.ts) for launch and mounting, [package handling](workstation/runtime.ts) for compilation and verification, and [the live inspector](workstation/apps/Live.jsx) for the running program.
- From `os/pulse/` run `npm run check:workstation` for the package and runtime examples. Use `npm run check:os` for the earlier desktop and `npm run check` for Pulse.

## Draft and Proof

Run `npm run workstation -w os/pulse` at the repository root, open `workstation/dist/patchos.html` under this directory, and launch Proof and Draft. In Draft, save a revision and find readers. Choose the ID shown in Proof, then refresh in Proof. Each refresh returns the latest saved revision and updates the word count. Revoke all, edit, save, and refresh again. The next read is denied. Already delivered copies cannot be withdrawn.

Each writer owns one in-memory document and each reader can accept one current assignment. Closing either process ends its participation. The review service binds access to the reader owner and calls a private endpoint under an explicit grant. These apps have no filesystem grants. See the [guide](../../ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/design-doc/01-patchos-intern-guide.md) and [browser check](../../ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/scripts/01-review.py).
