# Pulse audio workbench

For the programmable desktop and its three builds, start at the [project overview](WORKSTATION.md) and [roadmap](ROADMAP.md).

[Open on Slop](https://apps.slop.yolo.scapegoat.dev/pulse) or [use the tailnet server](https://apps.slop.f.scapegoat.dev/pulse). Guests can edit, compile and listen. For the offline version open `dist/pulse.html` directly in Chrome after building.

## Try a feedback loop

1. Start with Resonator. Choose **Load & play** to hear the synth, or **Open WAV** and load a local loop. Toggle **Wet** and compare the signals in the scope and spectrum.
2. Move Feedback while playing. The worklet reads a live control at the next block boundary. Change Delay to resize the ring. This builds another revision. Load it to hear the new delay.
3. Click the `old.mul(params.feedback)` line. Follow the inputs and users in Trace, inspect the read in Proof, and follow the multiply through Lowering to the Wasm instruction. Pin a selection or use Back. Generated instructions may have no direct source. The Wasm panel includes the binary download.
4. Open Perf. Benchmark times offline rendering including buffer copies. Profile counts executions in a separate instrumented module. Neither measures device CPU load. Compare the build and playback revision numbers before interpreting results.

## Authoring

The eight JS examples in [examples.ts](examples.ts) include a sequenced bass voice, reusable filters, a patch and a block processor. Start with this sample processor.

```js
pulse.program("Gain")
  .param("level", p => p.slider(0, 2).default(0.7).runtime()
    .doc(d => d.title("Output level")))
  .process(({input, output, params}) => {
    output.write(input.read().mul(params.level))
  })
```

Use Ctrl/Cmd+Enter to compile. JavaScript runs at build time in a Worker. The operations on symbolic samples construct Pulse IR. Only run trusted drafts, including previews. Preset changes replace the draft. The 17 raw JSON presets operate directly on Pulse wire data. Builder controls and documentation live outside the wire format.

The demo processes mono audio in 128-frame blocks with a 4096-byte processor state budget. [builder.ts](builder.ts) defines expressions and controls, [session.ts](session.ts) coordinates revisions, [inspection.ts](inspection.ts) records compiler relationships, and [audio.ts](audio.ts) owns playback.

## Coding agent

On Slop, open Agent and sign in. Choose a LunaRoute model when offered and a thinking level before starting a conversation. Use **New** to change these settings, or open a thread tab to reload its messages. Expand a tool row to inspect the arguments and result. Try sending “Add a live output trim to this resonator.” [agent.ts](agent.ts) opens a per-viewer Slop conversation. Send shares the current source, controls, selected compiler context, diagnostics, documentation and latest measurements with the configured model. WAV samples stay in the browser. Slop retains the conversation and charges the viewer's model budget. The model can read a bundled example, stage a unique exact edit or propose a replacement draft.

Review the change, then use **Compile preview** to run the proposed code separately. **Apply to editor** changes the draft. Compile and load it when ready. The standalone page provides offline commands for explanation, measurements and a simple gain edit.

## Build and publish

From the repository root with Node 24 and npm run

```sh
npm ci
cd os/pulse
npm run build
```

The build uses the compiler's browser entry directly. The Pulse compiler requests `keepOrigins: true` from the upstream Wasm backend so the inspector can trace instructions back to Mid values.

To update the existing mounts after building, run this from `os/pulse/`.

```sh
slop --server local push dist/slop --store pulse-app
slop --server yolo push dist/slop --store pulse-app
```

Only the manifest and hosted HTML go into that snapshot. The hosted page allows same-origin Slop requests. The standalone page disables network connections.

Read the [intern guide](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PULSE-002--programmable-pulse-workbench-and-interactive-compiler-graphs/design-doc/01-from-javascript-to-sound-with-interactive-pulse-graphs.md) for design background and the [diary](https://github.com/wesen/2026-12-13--pulse-ir/blob/fa05ab839fa615759c05a8ef2ce09248c4288956/ttmp/2026/12/12/PULSE-002--programmable-pulse-workbench-and-interactive-compiler-graphs/reference/01-diary.md) for implementation decisions and measured results.

## Agent examples

The Slop session exposes one tool, `eval({code})`. Each snippet below is an async function body. The API is also visible under **eval · Workbench API**. Each step gets a fresh worker. Staged text persists across steps in a turn. Applying it remains a separate action.

```js
return lab.draft.grep(/feedback/)
```

```js
return lab.rows().stage('Pulse')
  .where(row => row.op === 'p.fmul')
  .select().follow('inputs').list(row => row.text)
```

```js
lab.draft.write(lab.example('Gain'))
  .edit('0.7', '0.3')
  .doc(({source}) => ({ summary: 'Gain study, ' + source.length + ' characters' }))
const {report} = await lab.compile()
return { bytes: report.wasmBytes, work: report.work }
```

```js
lab.fragment(l => ({
  peak: async feedback => (await l.benchmark({feedback})).metrics.peak
}))
const sweep = []
for (const g of [0.2, 0.5, 0.7]) sweep.push([g, await lab.peak(g)])
return sweep
```

```js
lab.set('feedback', 0.44).display('Graph')
return (await lab.profile({feedback: 0.44})).metrics.profile.functions
```

Agent tests render the synth offline. Graph and slider operations refer to the installed editor build. **Ask** requests approval before each step. **Auto** runs trusted steps immediately. **Read-only** blocks workbench edits and navigation but still executes JavaScript. Workers are not a security sandbox. Stop cancels a pending step. This version uses new thread keys because Slop fixes the system prompt when a session is created.
