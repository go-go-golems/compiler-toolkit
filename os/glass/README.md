# Glass

Glass lets you step through a Courier process at its requests, inspect the suspended calls and continue a copy with a different reply. The viewer works offline. Each replay runs the compiled guest in a fresh WebAssembly instance.

## Try the two recordings

With Node 24, run `npm ci` at the repository root once. Run `npm run build -w os/glass` and open [dist/glass.html](dist/glass.html) directly in Chrome.

1. Select request 2 in **tree**. The suspended expression asks for a number at depth 1. The three frames are ordered from the outermost caller to the request. The last frame keeps two values, depth 1 and the left subtree's result 0.
2. **Replay from #02** resumes that image with the recorded answer 10. The computation returns 210. Enter 25 under **Override reply** and choose **Fork & resume**. The result becomes 225. Each internal node multiplies its answer by its depth, so the difference is `(25 − 10) × 1`. Try the same experiment at the root, request 8, where the multiplier is 3.
3. **Return to recording** restores the original. At request 4, the home parked the suspended process for beta. Request 5 records a different worker and generation. No authority moves into the browser.
4. Select **wc** and request 3. The second request read 32 bytes at guest address `0x100`. The memory panel shows those bytes and the open file's cursor is 32. The next reply would print a dot.
5. Step back to request 2 and choose **Fork at EOF**. The guest now calls `os.close(3)`. The recording expects `os.putc(46)`. Glass displays the new call and stops before delivering a reply. The cursor is still zero and the console is empty.

Use the request list, arrow keys or slider to move. Home and End jump to the first and last requests. Play advances through the selected run. Moving the cursor inspects existing images. Replay runs the selected suffix. Only the active fork is retained, and switching processes discards it.

## Export your own journal

Choose fresh absolute paths. npm runs each command in its workspace.

```sh
npm run -s courier -w os/courier -- run examples/wc.wat \
  --file /home/ada/log.txt=examples/log.txt --every 4 --journal /tmp/wc.sqlite
npm run build -w os/glass -- /tmp/wc.sqlite /tmp/wc.html
```

The export reads committed decisions in SQLite sequence order. It never opens a recovering home. SQLite can use WAL sidecar files while reading. The named HTML output must be new. The browser needs only that file. **Keep it private.** It contains guest programs, worker identities, arguments, recorded file data, saved images and console output. Use only trusted Courier journals and trusted HTML files.

## What a stop means

A stop is the instant after guest code asks a question and before its answer is delivered. The console and open handles reflect the preceding answers. The request panel shows the pending call and next recorded answer, including any transferred bytes. The result above the timeline belongs to the complete selected run. A frame's Word column uses Courier's stored representation, including the integer bits of floating-point values. Memory lists changed eight-byte words relative to the guest's initial data.

```text
journal ── readDecisions ─┐
                          ├─ recording by process ── HTML
demo ── Home + serve ─────┘                            │
                                              planStops + lower
                                                       │
                                               Process.start
                                                       │
                             selected image ◀────── request
                                  │                    │
                             Process.thaw         check saved state
                                  │                    │
                                  └────────────── match outgoing call
                                                       │
                                           deliver recorded or edited reply
                                                       │
                                            next request or result
```

- [Capture](src/record.ts) uses the real worker and [example programs](../courier/examples/programs.ts) for the demo. The journal path only reads.
- [Trace](src/trace.ts) reconstructs every stop. At a save or park it compares the canonical process image with the worker's copy. A verified stop uses the saved bytes. The request number selects the answer. Operation, arguments and outgoing data must all match before the answer can be delivered. A missing reply exposes the pending call. A mismatch stops replay. An unmodified replay also checks the committed finish.
- [Courier replay](../courier/src/replay.ts) supplies the same call and reply handling as the live worker. There is no destination for a message from the viewer. Changing an `os.ask` reply supplies one signed i32. Ending a successful `os.read` supplies zero and an empty payload. Later requests must match the recording. Forks can finish with different results.
- [The React inspector](src/app.tsx) keeps playback controls in Redux. The trace owns images and engines. [The exporter](src/build.ts) embeds the browser bundle, CSS and escaped journal data. The debugger has no HTTP API.

### Use the replay model directly

```ts
import { capture } from './src/record.ts';
import { Trace } from './src/trace.ts';

const [tree] = await capture();
const trace = new Trace(tree);
const { state } = trace.inspect(trace.original, 2);
console.log(state.frames.map(f => f.site.name));
console.log(trace.resume(2).results, trace.resume(2, 25).results);
```

### Scope

Use small trusted programs supported by Courier that reach their next stop, trap or finish in finite time, including under the chosen replacement. A long computation occupies the browser thread. Glass keeps one compact image per stop in memory. It can read a partial history up to the first missing decision. Its time axis is the sequence of committed requests for one process. Scheduler retries and wall-clock time are outside that axis. A fork exercises the guest against recorded replies. It cannot commit a service effect or be admitted as a running worker.

See [replay tests](test/trace.test.ts) for the supported cases and [the ticket](../../ttmp/2026/12/19/CTK-OS-005--glass-time-travel-debugger-for-courier/index.md) for browser verification.
