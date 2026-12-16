# PatchOS

From the repository root run the following with Node 24 and npm.

```sh
npm ci
cd os/pulse
npm run os
xdg-open dist/patchos.html
```

For HTTP development run `tmux new-session -d -s patchos 'python3 -m http.server 8119 --bind 127.0.0.1 --directory dist'` from `os/pulse`. Visit http://127.0.0.1:8119/patchos.html and rebuild after edits.

## Listening and editing

Click Play to enable audio. No authoring worker runs in the installed application. Click an active step to mute or restore it. Click an empty step to insert C2. Use the pitch selector under each number to choose a note, a rest (–) or Auto to restore the formula. Use Tone to change the running filter. Tempo and score changes replace the voice. Wet switches to dry monitoring. The instrument uses one mono voice with 128 samples per render call.

Choose a dialect, edit JSON and select Verify. Apply installs a verified change. Invalid drafts stay in the editor. Export saves installed programs only. Click an inspector event to select the causal root and open the program if the observed revision remains current. Clear the filter to resume browsing. Revoke Synth to deny future Play requests. Revocation alone leaves existing sound running. Destroy stops the application. Reset provisions the original project. Open project validates the file and asks for new grants before installing it silently.

## Wire reference

The project uses a fixed routing graph. A document names its dialect and version. See each verifier for the closed vocabulary. Numeric expressions are finite constants, permitted field names or three-element arrays such as `["mul","i",5]`. See language.ts for arithmetic and comparisons. All expression evaluation is bounded by the size of the decoded expression and the finite input domain.

| Input | Entry and effects | Source |
|---|---|---|
| ui/1 | Ordered widget tuples and event handlers. A handler updates count or tone and emits up to four Play, Stop, SetTone or Ping effects. | ui.ts |
| score/1 | Compute hit, pitch, level and decay over step index i. Produces a loop and one-pole Pulse text. | score.ts |
| pulse/1 | Verified scalar regions and bounded repeats. An explicit processor replaces the generated filter. A single writable f32 named tone supports the live knob. | ../pulse/src/verify.mjs |
| frame/1 | Compute x and y for 64 samples from i, x, rms and time. Draw a line or bars in a 640 by 160 surface. | frame.ts |
| agg/1 | Compute a slot and nonnegative integer increment from service, dispatch, reply, denied, seq and root. | aggregate.ts |
| patchos/1 | Installed program strings, logical connections and Tone. No credentials or live capabilities. | project.ts |

Host code owns the grant table, worker ports and browser APIs. Project data cannot provide callbacks. Workers isolate computation from rendering but do not make arbitrary JavaScript secure. This prototype has no hard real-time guarantees. The verifier work count differs from measured elapsed time. The inspector keeps recent metadata and current source rather than a history of every artifact.

Chrome 138 on Linux was exercised offline. Ticket scripts under PATCHOS-006 through PATCHOS-010 are milestone captures. Run the current end-to-end script from the repository root with a path to Playwright as the first argument. The early captures exercise earlier versions of the desktop.

## Hosted agent

The build also writes a two-file Slop application to `dist/patchos-slop`. Use a dedicated application and instance so Pulse keeps its current mount. Grant viewers access to the instance and enable the application sample policy for members with a model budget. The local HTML has no network dependency.

A hosted session exposes one async JavaScript tool. Ask mode requests approval before executing a step. Read-only suppresses workbench effects. The worker runs trusted JavaScript and is not a security sandbox. The host passes a copy of the program strings and diagnostic metadata. The user must accept proposed source into the editor and Verify and Apply it before it changes the installation.

```js
return lab.os.events.filter(e => e.method === 'Play').slice(-4)
```

```js
lab.draft.map(text => JSON.stringify({...JSON.parse(text), bpm: 120}, null, 2))
const {plan} = await lab.compile()
const {metrics} = await lab.profile()
return {tempo: plan.bpm, blocks: metrics.blocks}
```

Use the second example with Score selected. Only Score and Pulse have offline audio measurements. The other dialects return their verifier summaries. This host disallows navigation and direct live changes from eval.

## Applications and JavaScript

Applications previews the installed code and six runnable problems. View JSON shows the service tree. Start application replaces the current project and drafts and opens the relevant program. Pair counter runs without sound. Use Play in the audio examples.

In IR Studio choose JavaScript. Build JSON evaluates trusted code in a temporary worker and changes the draft. Verify and Apply install that tree. From JSON regenerates JS from the current JSON draft and replaces any custom JS. Project export stores installed trees only. Never build untrusted JavaScript.

```js
const accent = s => s.note(0, 43).note(2, null)
return patch.score().steps(16).bpm(115).wave("triangle")
  .hit(({mod}) => mod("i", 2))
  .pitch(({add,mod}) => add(36, mod("i", 5)))
  .level(0.5).decay(2).transpose(0).mute([])
  .use(accent).doc(s => ({summary: s.bpm + " BPM"}))
```

Step indices in code start at zero. Overrides replace the transposed pitch with an absolute MIDI number from 24 through 96 or a rest. The mute mask takes priority. For the full API see os/author.ts, os/score.ts and pulse/programs.mjs. Each program in Applications has a runnable JS representation.
