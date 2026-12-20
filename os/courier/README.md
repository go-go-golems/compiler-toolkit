# Courier

Courier stops a running compiled program, turns what is left of it into a few hundred bytes, and continues it on another machine. The other machine may have another processor. The program is not written for this: any program compiled to [Mid](../../packages/mid/README.md) whose imports are requests to the outside will do.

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

Calls stay ordinary native calls. Where a program calls an import, it writes the values it still needs to a place the guest cannot reach, and returns. Each caller tests one global after the call, writes its own values and returns too. Every such place, a *site*, also has an entry of its own that continues after the call. The driver enters the innermost one with the reply, then its caller with the result, until nothing waits.

So a program that does not stop pays a load and a branch per call that could, unless the call is inlined. A recursive Fibonacci, which does little but call, runs about 40% slower on uu, natively and as WebAssembly. A loop of loads and stores is no slower natively and 6% slower as WebAssembly. Code grows too: `wc` goes from 488 to 1,424 bytes of WebAssembly. A later stop writes only the frames made since the last one. [plan.ts](src/plan.ts) finds the sites, [lower.ts](src/lower.ts) changes the program and [process.ts](src/process.ts) drives it.

The image is JSON: the waiting calls and their values, the request, the changed globals and memory. [image.ts](src/image.ts) checks every part against the program before anything runs.

## Who may run it

The *home* keeps one record per process and performs its requests. [home.ts](src/home.ts) rests on two rules.

- **One decision.** A stopped process belongs to nobody until the home admits a worker. Until then its destination can change. From then on every other worker is refused, including an earlier one that still runs.
- **Numbered requests.** Request 7 is performed once. Whoever asks for it again hears the recorded answer. So a process can move while it waits, and one whose worker died continues from its last image without repeating an effect.

A home writes each change to its journal, synced, before it answers.

## What it does not do

- **Programs it refuses:** a growing memory, imported memories or globals, a start function, tables that change, and vectors, references or stack pointers kept across a call that can stop. The error names each.
- **Requests without determinism.** Between requests a program must compute the same thing again from the same image. Compiled Mid does, apart from the bits of a NaN.
- **Trust.** A node runs the program and is believed about what it asks. The home trusts the channel for the node's name, not the message. An image of a state that never happened is accepted if it is well formed, so keep images where only the home can write them.
- **Deep stops.** Frames have 1 MB of their own, below the guest's memory and out of its reach. A stop whose frames do not fit traps: that takes 43,690 waiting calls that keep two values each.
- **Detecting death.** The command line takes a node's exit for its death. A home in JavaScript is told with `recover`. Being wrong is safe: the old worker is refused. `relocate` moves everything off the nodes that are gone.

## Tests

`npm test -w os/courier`. Expected results come from the original programs on Mid's interpreter, which knows nothing of stopping. At every stop the native image must equal the WebAssembly image. The gate runs this on x86-64 and AArch64, which makes their images equal too. The home runs through every schedule of a short run in which messages are lost and repeated, nodes go, and live workers are given up by mistake. The design and its measurements are in ticket CTK-OS-002.

`src/services.ts` has the requests the home performs: files to read and a console. Add one there, and say in `touches` which guest bytes it sends or fills.
