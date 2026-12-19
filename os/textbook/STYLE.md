# STYLE.md — the writer's specification for *Programmable Operating Systems*

The book teaches modern operating systems by building small ones that run in WebAssembly inside one HTML page. The
subject is operating systems; WebAssembly and compiler-toolkit are the tools that make each mechanism concrete and
runnable. It is an executable textbook in the method of the Executable Textbook Handbook: chapters in a small markdown
dialect, figures computed by scripts, runnable sketches on a bench, check scripts that assert every number.

Read this file completely before you write. Then read the preface and Chapter 1 (`chapters/00-preface.md`,
`chapters/01-virtual.md`): they are the house style made concrete, and your chapters must read as the same book.

## 1. Files and places

All paths are under `os/textbook`. You own exactly these, for each chapter `NN-slug` in your brief:

| path | what |
|---|---|
| `chapters/NN-slug.md` | the chapter |
| `figs/NN-slug/*.js` | figure and walkthrough generators |
| `sketches/NN-slug/*.js` | sketches (each file is one sketch; its id is `NN-slug/name`) |
| `checks/NN-slug.js` | the chapter's check script |
| `refs/NN-slug.js` | the sources the chapter links (§6) |
| `glossary/NN-slug.js` | the terms the chapter defines (§5) |
| `lib/<your modules>.js` | new library modules the brief names (for example `lib/os2.js`), and others you need, named after your chapter or OS |
| `work/NN-slug/` | scratch: downloads, experiments, notes |

Read-only for you: `lib/wat.js`, `lib/machine.js`, `lib/draw.js`, `lib/os0.js`, `lib/programs.js`, `lib/ssa.js`,
`lib/ctk.js`, `lib/ctk.bundle.js`, `harness/`, `reader/`, `build.js`, `plan.js`, `refs.js`, `STYLE.md`, and every
other chapter's files. If you need more from a shared module, write your own module that wraps or extends it. Put your
guest programs in your own module (for example `lib/programs-05.js`), not in `lib/programs.js`. Do not run `build.js`;
the coordinator builds and publishes. Write your chapter file early and keep it current, so that nothing is lost if
your session is interrupted.

## 2. Research

Your brief lists the sources for each chapter. Before you cite a paper, project or document, open it (WebFetch, or
WebSearch to find it) and read enough to support exactly what you say. Cite only what you opened, or a standard
textbook you can describe accurately. Where a source is a 2026 preprint, say so. Claims about a project's code come
from its code: the local sources relative to the book are `../..` and `../pulse`
(PatchOS); read them, and quote file paths. Budget: about ten source fetches per chapter. Do not paste copyrighted text:
paraphrase; one short quotation per source at most.

## 3. The reader and the voice

The reader is a programmer who has shipped web applications in JavaScript and has never studied operating systems or
compilers. They read the book in order. Everything Chapter 1 to the chapter before yours defined is known; nothing else
is. Mathematics: arithmetic and simple algebra; anything more is defined where it is used.

The voice is the textbook-authoring skill's (Peter Norvig's technical style). Its rules, in short:

- **Foundation first.** List the terms a section needs and define them in dependency order before using them. Each
  term is **bold** where it is defined, once, in the book.
- **Why before how.** Every mechanism answers a question: what problem it solves, what breaks without it, what people
  get wrong about it. Say that before the code.
- **Concrete.** Real code, real output, real traces, one small example followed from input to output. A number only
  where it teaches: a threshold, a cost that changes a decision, a surprise, a sanity check the reader can repeat.
  Every number comes from a script you ran.
- **No analogies.** No kitchens, traffic, doors, postal metaphors. Explain systems in their own terms.
- **No filler.** No preamble, no hedges, no "it is worth noting", no "of course", no "let's", no "In this chapter we
  will". Bullets are complete sentences.
- **Paragraphs that develop an idea**, broken by code, tables and figures that do work prose cannot.
- **Sources where they are used**: the first time a chapter names a method, system or result, link its source.

Exemplar of the lead paragraph (Chapter 1): problem, mechanism, what the reader can do afterwards, in four to six
sentences. Exemplar of a section: §1.4 of Chapter 1 (a comparison table, then a sentence on each row that matters,
then a Careful callout for the trap).

## 4. The markdown dialect

- One `# Title` line, then the lead paragraph. Sections are `## N.k Title` (sentence case), except the closing
  `## Key points` and `## Further reading`. Subsections `###` sparingly.
- Inline: `**term**` at its definition, `*emphasis*`, `` `code` ``, math `$…$`, display math `$$ … $$` on its own
  line (KaTeX).
- Code fences: `js` (host and kernel code), `wat` (guest code, one instruction per line, flat form), `text`.
- Tables: GitHub pipe tables; right-align numbers with `---:`.
- Callouts: a blockquote whose first word is bold: `> **Try it.** …` (always links a sketch, says exactly what to
  change and what to watch), `> **Exercise.** …` (a question and the shape of its answer), `> **Careful.** …` (a trap).
  About four Try it, two or three Exercises and one or two Careful per chapter.
- Links: `[text](lab:sketch?id=NN-slug/name&param=value&step=k)` opens a sketch on the bench with those parameters
  (each must exist in the sketch's `meta.params`, in range); `[text](lab:demo?id=ref-id)` opens a source card
  (the id must exist in `refs/` or `refs.js`); `[Chapter N](lab:book?ch=N)` jumps to a chapter. Ordinary `https://`
  links leave the book; use them rarely, prefer source cards.
- Figures: a marker line, an empty svg fence, a blank line, and the caption paragraph:

  ````md
  <!-- fig:NN-slug/name -->
  ```svg
  ```

  **Figure N.k.** What is drawn, how it was obtained, and what to look at.
  ````

  `node harness/figs.js chapters/NN-slug.md` runs `figs/NN-slug/name.js` and pastes its SVG into the fence. Rerun it
  after every generator change. The svg root is `<svg viewBox="0 0 680 H" font-size="11">` with no width or height.
- Walkthroughs: a marker line `<!-- walk:NN-slug/name -->`, a blank line, then `**Walkthrough N.k.** caption`. The
  generator `figs/NN-slug/name.js` exports a function returning `{ title, frames: [{ svg, caption }] }`, from the real
  implementation. Use one when three to eight discrete steps carry an idea.
- No raw HTML in prose.

## 5. Terms and their order

Each chapter adds `glossary/NN-slug.js`:

```js
module.exports = [
  ['context switch', 'context switch(?:es)?'],        // the term, a regex of spellings that count as a use
  ['fuel', 'fuel', { }],                                // opts: { cs: true } for case-sensitive terms such as acronyms
];
```

The checker (`node harness/check.js chapters/NN-slug.md`) reads the book in order and fails if a term is used in a
paragraph before the paragraph that defines it in bold (the chapter's lead paragraph is exempt). A use before the
definition is allowed when it points to it: "fuel (§6.2)", "a capability (Chapter 10)". Terms already defined:
everything in `harness/glossary.js` and earlier chapters' `glossary/` files. Do not redefine them; link back with
"(§1.3)" or "[Chapter 1](lab:book?ch=1)" when a reminder helps. Choose spellings that do not match ordinary words
(for "pass", match "compiler pass(?:es)?"; do not list words like "step" or "call").

Terms defined in Part I that you may use freely: operating system, kernel, process, instruction, privilege mode,
trap, system call, interrupt, address space, virtual machine, WebAssembly, module, instance, engine, host, guest,
linear memory, import, export, stack machine, validation, step, crossing, monitor (Chapter 1); intermediate
representation (IR), register machine, static single assignment (SSA), basic block, control-flow graph, block
parameter, compiler pass, interpreter, differential testing, instrumentation, provenance (Chapter 2); loader,
linking, application binary interface (ABI), file descriptor, copy-in, copy-out, ambient authority, capability (a
first definition; Chapter 10 develops it), handle, preopen, component model, WIT (Chapter 3).

## 6. Sources

`refs/NN-slug.js` exports an object of source cards:

```js
module.exports = {
  draves91: { kind: 'paper', title: 'Using Continuations to Implement Thread Management and Communication in Operating Systems',
    authors: 'Richard P. Draves, Brian N. Bershad, Richard F. Rashid and Randall W. Dean', year: '1991',
    about: 'One sentence: what it shows and why this chapter cites it.', links: [['https://doi.org/10.1145/121132.121155', 'SOSP 1991']] },
};
```

Ids are lowercase letters and digits. Reuse an id from `refs.js` or an earlier chapter's file when it is the same
source. Link each method's source at its first use: "Draves and colleagues showed … ([Draves et al., 1991](lab:demo?id=draves91))".
Further reading lists five to ten sources you opened, each with one line on why to read it.

## 7. Figures

A figure is computed: a generator in `figs/NN-slug/` evaluates the real code (the book's library, your module) and
prints the SVG. Start every generator with `const S = require('../_svg.js');` and use its helpers (`S.svg`, `S.rect`,
`S.text`, `S.line`, `S.arrow`, `S.path`, `S.mono`). Colour comes only from the vocabulary: strokes `ink mut acc hair`,
with `dash` or `dot`; fills `f-ink f-mut f-acc f-fill f-fill2 f-paper f-sel`; text `mut acc it b lbl`. No hex
colours, no style elements, no images. Red (`acc`) marks the one thing the caption is about. Rounded coordinates.
Under 60 KB per figure.

Kinds that suit this book: architecture (who calls whom, Figures 1.1 and 1.3), the bytes or state of a thing (Figure
1.2), a pass over code (Figure 1.4), state over time (stack depth, queue contents, which process runs, per step),
cost against size with the fitted relation (Figure 1.5), small multiples comparing policies on one workload, and
sequence diagrams of messages between processes. Every playground that animates gets a static figure of its whole run.
Draw the input of every transformation before its output.

After every change: `node harness/check.js chapters/NN-slug.md --figs`, then **look at every PNG** in
`harness/_figs/NN-slug-*.png` (use the Read tool on the image) and fix overlapping or clipped labels.

## 8. Sketches

A sketch is a CommonJS module, run on the bench and headless by `harness/run.js`:

```js
const D = require('book:lib/draw');                    // colours (D.C), text, label, box, rule, clear, stepAt, funcLines, chr
exports.meta = { title, chapter: 'N', about: 'one sentence', size: [640, 420],
  params: { program: { value: 'a', options: ['a', 'b'] }, quantum: { value: 50, min: 10, max: 200, step: 10, label: '…' },
            step: { value: -1, min: -1, max: 500, step: 1, label: 'step (−1 plays)' }, rate: { value: 8, min: 1, max: 30, step: 1, label: 'steps per second' } } };
exports.setup = ({ w, h, params }) => state;            // run the whole simulation here and keep its trace
exports.draw = (ctx, env) => { const k = D.stepAt(env, n, env.params.rate); … };   // draw state k of the trace
```

Rules: require only `book:lib/…` modules or another sketch (`book:NN-slug/name`); no DOM, no network, no timers;
seeded randomness only; a frame under about 100 ms; the t = 0 frame is already informative and labelled; draw ink on
paper with `D.C` colours (the canvas stays light in dark mode). A sketch that steps through a run declares `step` and
`rate` and calls `D.stepAt`, which drives the bench's timeline. `sketches/01-virtual/stepper.js` is the model.
Check: `node harness/run.js sketches/NN-slug/name.js --steps 0,10,40 --param k=v` and look at the PNGs in
`sketches/NN-slug/_render/`.

## 9. The shared library

| module | what it gives you |
|---|---|
| `lib/wat.js` | `wat(text)` → bytes for the book's WAT subset (i32; func imports; one memory; globals; data; exports; start; flat instructions with `$names`); `wat.withMap(text)` → `{ bytes, map }` with section and instruction byte ranges |
| `lib/machine.js` | `decode(bytes)`, `validate(mod, { trace })`, `new Machine(mod, imports, { fuel, maxDepth })`; `m.call(name, args)`, `m.step()` → event `{ op, func, pc, crossing?, mem?, trap?, suspend? }`, `m.run(limit)`, `m.status` ('idle', 'running', 'done', 'trapped', 'out of fuel', 'suspended', 'exited'), `m.result`, `m.counters` `{ steps, crossings }`, `m.memory` (Uint8Array), `m.stack`, `m.frames`. A host function receives `(…args, machine)` and may return `Machine.SUSPEND` to suspend the guest at the call; `m.resume(value)` completes the call. `m.refuel(n)` continues a run stopped by fuel. `m.snapshot()` → plain data (JSON-safe), `Machine.restore(mod, imports, snap)` rebuilds it. `Machine`, `Trap`, `LinkError`, `PAGE` |
| `lib/os0.js` | `os0(bytes, { input, engine: 'machine' \| 'native', fuel, trace })`, `makeConsole(input)` |
| `lib/programs.js` | Part I's guest programs as WAT strings (hello, upper, spin, oob, invalid.*, priority, clamp, sum, total) |
| `lib/ssa.js` | `toSSA(mod)` for straight-line code, `midText(r)` |
| `lib/ctk.js` | compiler-toolkit bundled: `lift(bytes)` → `{ module, ir }` (Mid IR; `ir.fn('f0')`, `String(fn)`, `fn.blocks`, `b.params`, `b.terminator`, `v.history()`, `v.loc`), `instantiate(c, resolve)` → `inst.invoke(name, args)`, `profileMid(ir, module, { mode: 'blocks' })`, `readProfile(layout, region)`, `tk` (toolkit: `tk.ir`, `tk.pass`, `tk.std.fold`, `tk.std.dce`, `tk.seq`), `mid` |
| `lib/draw.js` | sketch drawing helpers and the step convention |

The browser's engine is available to sketches and checks as the global `WebAssembly` (use the synchronous
`new WebAssembly.Module(bytes)` and `new WebAssembly.Instance(module, imports)` for small modules). The teaching
machine is the book's reference: it counts steps and can stop, suspend and snapshot. Where your chapter runs a program
on both, a check asserts they agree on everything both can observe.

## 10. Cost model and conventions

The book counts three things, defined once, and every implementation counts them the same way:

- a **step**: one instruction executed by the teaching machine, structured markers included (§1.6);
- a **crossing**: one call across the host–guest boundary, either direction, its return included (§1.6);
- a **byte copied**: one byte moved between a guest's linear memory and kernel memory, either way (Chapter 3).

Report cost in these units, measured by the shared implementation. Wall-clock time only where the subject is time,
and then measured in a check and stated with the machine.

| convention | value |
|---|---|
| guest code | WAT, flat form, one instruction per line, `$names` |
| kernel code | JavaScript, CommonJS modules in `lib/` |
| entry point | export `_start`, `() → ()` |
| console | imports `os.putc(i32)`, `os.getc() → i32` (−1 at end of input) |
| errors from system calls | negative numbers in Linux's numbering: −2 ENOENT, −9 EBADF, −13 EACCES, −14 EFAULT, −22 EINVAL |
| file descriptors (Chapter 3) | 0 standard input, 1 standard output, 2 standard error |
| page | 65,536 bytes |
| numbers | decimal unless `0x…`; byte order little-endian |
| example operating systems | OS-0 Bare (1), OS-1 Loader (3), OS-2 Fibers (5), OS-3 Fuel (6), OS-4 Postbox (8–9), OS-5 Keys (10), OS-6 Sieve (12), OS-7 Monolingual (13), OS-8 Patchwork (14), OS-9 Courier (17–18), OS-10 Bazaar (19), OS-11 Amber (20), OS-12 Tenant (21) |
| an example OS's code | `lib/osN.js`, self-contained: it may use `lib/machine.js` and Part I's modules, not another Part's OS module |

Never introduce a second value for anything in this table.

## 11. Chapter shape and length

1. Title and lead paragraph.
2. Foundation sections: definitions in dependency order, each made concrete.
3. Technique sections: the question, the mechanism, code, a worked trace, a figure, a sketch with a Try it.
4. The build: the chapter's example operating system (or its piece of one), as real code in `lib/`, shown condensed
   in the chapter, run on real guest programs, with a table of results.
5. A frontier paragraph or section: what current research (2023–2026) does here and what is open.
6. `## N.k Toward a reusable API`: the signatures the chapter added, with one line each.
7. `## Key points`: six to ten complete sentences that add nothing new.
8. `## Further reading`.

Length: 25,000 to 40,000 characters of prose per chapter, not counting figure SVG. Four to six figures, at most one or
two walkthroughs, one to three sketches.

## 12. Checks

`checks/NN-slug.js` asserts the numbers a reader reasons with: results of the chapter's programs, counts in its
tables, the relations it states (fit or exhaustive check on small cases), agreement between engines. It may read its
own chapter's markdown (for instance to check that a listing equals the program it runs). It must not read the
toolchain (`harness/`, `reader/`, `build.js`, `STYLE.md`). It exits 0 and prints `checks/NN-slug.js: ok`.

## 13. Done means

- `node harness/figs.js chapters/NN-slug.md` has pasted every figure.
- `node harness/check.js chapters/NN-slug.md --figs` exits 0, and you have looked at every figure PNG.
- `node checks/NN-slug.js` exits 0.
- Every sketch runs headless (`node harness/run.js …`) and you have looked at its frames.
- Every named method links its source at first use, and every source was opened.
- Your final reply is short: per chapter, the sections, the figures and sketches, what the chapter found or measured,
  and anything you could not verify.

## 14. Lessons so far

- Chapter 1's check caught a real bug (the assembler counted a block's result as the function's). Assert the facts
  the text relies on; do not trust a listing you did not run.
- The term-order rule fired on terms used one section early. Define first, or point: "(§3.2)".
- Show the input of every transformation before its output, and walk a trace by step number rather than narrating
  long sequences in prose.
- Figures: label overlaps were only found by looking at the PNG.
- The first newcomer read (Preface and Chapter 1) found 28 problems. The most harmful: a count the reader could not
  reproduce from the listing (the hidden final `end`), a sketch that contradicted its own text (labels in scope), and
  terms used without definition (register, program counter, call stack, `if`, numeric branch depths). Print every
  program a chapter runs or counts; define every instruction and notation the reader must follow; check that each
  sketch frame shows what its Try it says; never use one word in two senses (entry point; module).
