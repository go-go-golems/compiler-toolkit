# Courier

Courier stops a running compiled program, turns what is left of it into a few hundred bytes, and continues it on another machine. The other machine may have another processor. The optional [continuation compiler](../../packages/continuations) accepts a subset of [Mid](../../packages/mid/README.md) whose imports are requests to the outside.

```sh
npm run courier -w os/courier -- run examples/wc.wat --file /home/ada/log.txt=examples/log.txt
```

`wc` counts a file, 32 bytes at a time. Here it alternates between native code and WebAssembly at every request. It prints what it prints undisturbed: eight dots, then `12 244`.

Nodes can be anywhere a shell command reaches. On two machines with this repository installed:

```sh
npm run courier -w os/courier -- run examples/wc.wat --file /home/ada/log.txt=examples/log.txt \
  --node a="ssh one 'cd compiler-toolkit && npm run -s courier -w os/courier -- node'" \
  --node b="ssh two 'cd compiler-toolkit && npm run -s courier -w os/courier -- node'"
```

With `--journal FILE`, the same command continues a run that was cut off. `describe examples/wc.wat` lists where a program can stop and what it keeps there.

## From JavaScript

```ts
import { Process, native, planStops, web } from '@go-go-golems/ctk-courier';

const plan = planStops(program);          // refuses, with every reason, a program it cannot stop
plan.describe();                          // sites, kept values, entries: nothing runs
const guest = plan.lower();

let p = Process.start(guest, native, '_start');
while (p.request) {
  p = Process.thaw(guest, web, p.freeze()); // anywhere: freeze ends this object, thaw makes another
  p.reply(answer(p.request));               // runs until the next request or the result
}
p.results;
```

`p.read` and `p.write` reach the guest's memory while it waits. `p.image()` copies it without ending it.

## How it stops

Calls stay ordinary native calls. Where a program calls an import, it writes the values it still needs and returns. Each caller tests one global after the call, writes its own values and returns too. Every such place, a *site*, also has an entry of its own that continues after the call. The driver enters the innermost one with the reply, then its caller with the result, until nothing waits.

So a program that does not stop pays a load and a branch per call that could, unless the call is inlined. A later stop writes only the frames made since the last one. [plan.ts](../../packages/continuations/src/plan.ts) finds the sites, [lower.ts](../../packages/continuations/src/lower.ts) changes the program and [process.ts](src/process.ts) drives it.

The image is JSON: the waiting calls and their values, the request, the changed globals and memory. [image.ts](src/image.ts) checks every part against the program before anything runs.

## Who may run it

The *home* keeps one record per process and performs its requests. [home.ts](src/home.ts) rests on two rules.

- **One decision.** A stopped process belongs to nobody until the home admits a worker. Until then its destination can change. From then on every other worker is refused, including an earlier one that still runs.
- **Numbered requests.** Request 7 is performed once. Whoever asks for it again hears the recorded answer. So a process can move while it waits, and one whose worker died continues from its last image without repeating an effect.

## Running a home

`new Home()` stores decisions in SQLite in memory. `Home.open(path, { files, place, scheduler })` uses a local SQLite database in WAL mode with full synchronization. Each insert records one complete decision. The file format replaces the experimental line journal. Use a fresh file. Keep one home per database and the same immutable file set throughout a run. File descriptors are process-local read handles. The home checks file content identities on restart.

`home.work(node)` discovers an offer. `home.admit(owner, offer)` consumes that revision for one channel lifetime and returns its generation, original image and replay boundary. `attach(home, owner, readable, writable)` binds the channel to a node and worker chosen by the home. The CLI uses one live pipe per node. With a scheduler, `home.arrive(owner)` retires any previous worker on the same node and makes its work available for recovery. A late `home.depart(owner)` for the old channel leaves the replacement in place. An operator may also use `home.recover(id, node, generation)`. A checkpoint records the request its image awaits. Repeated or delayed saves cannot move this number backwards after earlier replies are discarded. After restart a running admission is retired before any new admission. Replaying earlier replies never repeats their placement advice. `inspect(guest, web, home.history(id))` follows recorded answers offline from a saved checkpoint.

The console is a durable string. A restarted command displays the accumulated string again. An external terminal or service has no transaction with the home.

## What it does not do

- **Programs it refuses:** a growing memory, imported memories or globals, a start function, tables that change, and vectors, references or stack pointers kept across a call that can stop. The error names each.
- **Requests without determinism.** Between requests a program must compute the same thing again from the same image. Compiled Mid does, apart from the bits of a NaN.
- **Trust.** A node runs the program and is believed about what it asks. The home trusts the channel for the node's name, not the message. An image of a state that never happened is accepted if it is well formed, so keep images where only the home can write them.
- **Storage limits.** The first 1 MiB holds frames. The continuation compiler relocates guest memory above them. The memory exposed by `Process` still begins at logical address zero. Retained frames share that budget across stops. Images have a 64 MiB limit.
- **Outside effects.** An answer from `perform` and its effect are one record in the store. A message sent or a relay switched is not in that record: the home can stop between the two.
- **Detecting death.** The command line takes a node's exit for its death. A home in JavaScript is told with `recover`. Being wrong is safe: the old worker is refused.

## Tests

Use the repository gate with `npm run gate -- test --base <branch-base>`. Expected results come from the original programs on Mid's interpreter, which knows nothing of stopping. Native and WebAssembly producers are compared by decoded state on each architecture. A separate two-host test transfers actual checkpoint bytes. The home runs through every schedule of a small hand-off with lost and repeated messages, dead workers and one given up by mistake. CTK-OS-003 records the original design. [CTK-OS-004](../../ttmp/2026/12/19/CTK-OS-004--consolidate-courier-and-compare-guest-memory-layouts/index.md) compares the two layouts and documents the integrated version.

`src/services.ts` has the requests the home performs: files to read and a console. Add one there, and say in `touches` which guest bytes it sends or fills.

### Requests that somebody answers later

The home performs a request at once. `perform` can say `null` instead: the answer comes from outside, from a person for example. The home then writes the question down, and the worker parks the process.

```ts
import { Home, perform } from '@go-go-golems/ctk-courier';

const home = new Home({ perform: (call, handles, files) => call.op === 'os.ask' ? null : perform(call, handles, files) });
home.spawn({ process: 'p', program, entry: 'main', node: 'alpha' });
// a worker runs p until it asks
home.questions();                       // [{ process: 'p', id: 1, call: { op: 'os.ask', args: [1], … } }]
home.reply('p', 1, { results: [50] });  // p is offered to a worker again
home.reply('p', 1, { results: [51] });  // Refused: the first answer counts
```

While p waits it is an image in the store, and no worker holds it. The next worker makes the same request again and hears the recorded answer, as after a recovery. `questions` reads and changes nothing. `id` counts the questions of a process, so an answer never reaches a question that somebody did not see.

### Programs that are not compiled

The home and `serve` only need a program that stops at numbered requests and is bytes while it waits. `kind` says how to check, start, thaw and answer such a program ([src/kind.ts](src/kind.ts)). `compiled(open)` is the kind described above and the default. Give the home and its workers the same kind: `new Home({ kind })` and `serve(ask, { kind })`. [The test](test/waiting.test.ts) has the smallest one, whose programs are lists of questions.

### A new version of a program

`home.update(process, program, image)` continues a parked process as another program. The image is of the new program, has heard the answers recorded so far and waits for the next request. Whoever makes it vouches for that. For a compiled program this means running the new version from its entry against the journal's answers. The home checks the image and its request number. Offers of the old version are over, and so is a question that was open: the next worker asks what the new version asks.

### Passive readers

`readDecisions(path)` reads a trusted SQLite journal in sequence order on a read-only connection. This works while a worker is admitted. Opening a home instead would initiate recovery. The result includes program text, guest bytes and service replies, so treat it as private.

`@go-go-golems/ctk-courier/replay` is the portable part of the worker. For example, given a lowered guest, an image and the matching decision, a debugger can check the complete outgoing call before resuming.

```ts
import { Process, web, outgoing, deliver, pack } from '@go-go-golems/ctk-courier/replay';

const p = Process.thaw(guest, web, image);
try {
  const r = p.request!;
  if (r.n !== decision.n || pack(outgoing(p, r)) !== pack(decision.call)) throw Error('different request');
  deliver(p, r, decision.answer);
  console.log(p.request, p.results);
} finally {
  p.close();
}
```

`decode(guest, image)` reads the frames without running guest code. The replay entry has no transport, scheduler, database, or native launcher.
