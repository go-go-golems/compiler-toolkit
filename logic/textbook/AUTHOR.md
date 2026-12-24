# Author's handbook for "Building Logic Engines"

You write one chapter: its text, its engine code, its figures, its interactives, its playground and its checks. Everything a reader sees comes from code that runs. Someone else updates the artifact; you only write files in this folder.

## 1. Read first, in this order

1. This file.
2. `plan/plan.md`: the section for your chapter (`awk '/^### N\. /{p=1;print;next} /^##/{p=0} p' plan/plan.md`), plus "How to read"/dependencies at the end. The plan fixes the topics, the terms your chapter introduces and the sources. You decide the order of sections inside the chapter if the plan's order would use an idea before it is taught.
3. `chapters/3.md`, `sketches/03.js`, `playgrounds/03.js`, `figs/03.js`, `checks/03.js`: the models for tone, size and code. Read them completely.
4. The full text of the chapters your chapter builds on (named in your task) and their notes `lib/NN.md`; for all other earlier chapters `node harness/digest.js N` (what each promised, defined and proved).
5. `lib/logic.js` (the shared engine of chapters 1 to 3), `lib/viz.js` (drawing), `lib/book.js` (the sketch contract, 20 lines).

## 2. Files you own (NN is the chapter number with two digits)

| File | Content |
|---|---|
| `lib/NN.js` | The chapter's engine. A plain script that runs in node and in the browser: `const Name = (() => { …; return { … }; })(); globalThis.Name = Name;`. May use the globals `L` (lib/logic.js) and the globals of earlier chapters' files. No imports, no external libraries. |
| `lib/NN.md` | Notes for later authors, at most 60 lines: the global's name, exports with signatures, data shapes, invariants, what is deliberately left out. |
| `chapters/N.md` | The text (N without leading zero). |
| `sketches/NN.js` | The interactives, ids `NN/name`. |
| `playgrounds/NN.js` | One playground (a second one if the chapter truly has two different things to try). |
| `figs/NN.js` | `module.exports = { name: () => svg or text }`: static figures and printed traces, computed by the engine. Names must be unique in the whole book: prefix them with a word of your chapter. |
| `checks/NN.js` | A node script that asserts every number and claim of the text. |

Every file of yours is wrapped in a scope of its own on the page, so top-level names in two chapters cannot collide; only what you put on `globalThis` is shared.

Never edit any other file: not `lib/logic.js`, `lib/viz.js`, `app/*`, `harness/*`, `plan.js`, nor other chapters. If a shared file has a bug or lacks something you need, put a helper in your own file and say so in your final report. Other authors work at the same time.

## 3. Build and test

```
CH=1,2,N OUT=build/N node harness/build.js        # NEVER without OUT: dist/ belongs to the editor. CH: the chapters you build with (add those you link to). Fix every error; read every warning.
node checks/NN.js                                 # must end with "checks/NN ok"
OUT=build/N SHOTS=/tmp/shots-N python3 harness/shoot.py N full     # mkdir -p the SHOTS folder first; drives every control in Chrome at five sizes
OUT=build/N python3 harness/pack.py N             # review/packN: chapter.txt plus one PNG per figure, as a student gets them
```

Then **look**: open with the Read tool the PNGs in `review/packN` (make one contact sheet with Pillow to save time) and your playground's screenshots at 1440 and 390 px. Look for text that overlaps, is cut off, or sits on a line; empty areas; labels the text has not introduced. The machine has two cores shared with other authors: the harness scripts wait for each other through a lock; in browser scripts of your own take the same lock (`fcntl.flock(open('/tmp/browser.lock','w'), fcntl.LOCK_EX)`), close the browser at the end, and keep any single check under about 20 seconds.

`const { L, V } = require('../harness/load.js')(N, 'PROGS, helper')` at the top of a check loads the library, all engine files up to N, and your sketches (if a file of another chapter is being edited and does not load, wait a minute and try again); names listed in the second argument (defined at the top of your sketch file) appear in the global `S`.

## 4. The text

**Reader.** A working programmer or second-year student who knows one programming language, arrays, hash tables and trees, and has read the earlier chapters this one builds on, and nothing else. No prior knowledge of logic programming, compilers, databases or garbage collection.

**Shape.** `# Title` (exactly the plan's title without the number). One lead paragraph: what problem this chapter solves, why it comes now, and what the reader can do at the end (two or three abilities that the exercises really train; the student reviewer tests each). Then sections `## N.1 …` to about `## N.10`, the last numbered one `## N.x Toward a reusable API` (a table of operations, then the playground card), then `## Key points` (each bullet a full sentence that the chapter has shown) and `## Further reading` (three to six linked sources, one sentence each on what to find there).

**Size.** 25,000 to 33,000 characters of prose as the build counts it, 7 to 9 interactives, 2 to 5 static figures or printed traces, 3 self-checks, 4 to 6 exercises with answers, one playground. Section by section: a problem or question, then the idea, then a small example worked in full, then the code or the general rule, then something for the reader to do.

**Voice.** Plain, precise, calm. Norvig-style: foundation before implementation, why before how. Short declarative sentences, developed paragraphs. "We" for author and reader together, "you" for instructions. Everyday words before technical ones.
- No analogies, metaphors or stories (no kitchens, no traffic, no "think of it as"). Explain things in their own terms with definitions, traces and pictures.
- No filler: no "it is worth noting", "of course", "simply", "as we can see", "in this chapter we will explore". No hype. No rhetorical build-up. No em dashes; use a full stop, a comma or a colon.
- Numbers only where they teach. Say what a cost unit counts before the first number. Prefer counted operations to milliseconds; a time measured on this machine is not a fact about the reader's.
- One name for one thing. Do not call a thing by a second name for variety. Keep the names of earlier chapters (goal list, choice point, trail, head attempt, least model, round, unify, deref, bind). Copies of clause variables are written X_1.
- Say what a construct does *not* mean where the plan names a likely confusion, in a `> **Careful.**` box or in the text.

**Terms.** The first time a technical word is needed, define it in a sentence and set it in bold there, once in the whole book, in a body paragraph or list item (bold builds the index). Use it only after that. The build warns about uses before the definition: fix them, unless the word is meant in its ordinary sense. Do not use bold for emphasis (use *italic*). Terms from earlier chapters are not defined again; recall them with a link such as §3.4.

**Running examples.** The graph a→b, b→c, c→a, c→d with `edge/2` and `path/2` runs through the book. Use it wherever it can show the point, and add one small example that belongs to your chapter.

**Sources.** Link the original source at the first use of an idea, `[Author (year)](url)`. Only links that stand in the plan or that you have opened yourself with WebFetch. If you state something about a real system or a paper's result, check it in the source first and attribute it. Paraphrase; never copy sentences. If you cannot check it, leave it out.

**Code in the text.** Listings come from `lib/NN.js` so that they are what runs. Write the library so that its core reads well in print: small functions, comments that say why, lines of at most 88 characters. Under a first listing explain the shape of the data and every helper that it calls but does not show. If a listing leaves something out, say so.

### Lessons from the first three reviews (each of these was a real finding)

1. Introduce a word before a caption, a control or a legend uses it.
2. Before an algorithm, let the reader do the same work by hand on a small case, and print one such run completely, step by step. Give a second case for practice.
3. An interactive's instructions must work on the state it opens with. Try them.
4. Re-derive every exercise answer and check it in `checks/NN.js`. An exercise that repeats an example from the text tests nothing; change the case.
5. Do not overclaim. "Always", "never", "every" must be true and shown. Say which case a claim is for (this query, this order).
6. When a chapter drops or changes something an earlier chapter had, say so and say why.
7. If a figure shows a program, print the program near it, with clause numbers when the order matters.
8. Do not put two new ideas into one section, and do not end a chapter with three new algorithms on one page. Give each one a run.
9. Show how the finished thing is called and how its result is read (four to six lines).
10. A key idea must not sit in the last paragraph of the API section. If the lead promises it, it has a section.
11. If the interactive prints the result before the reader could guess, start it hidden (`paper: {…}` in the sketch names the parameters for print).
12. The reader should be able to predict, by a rule you state, which cases go wrong. Then ask for a prediction on a new case.

## 5. Markdown dialect

- `<!-- fig:NAME -->` then a paragraph `**Figure N.k.** caption.` Figures and Interactives are numbered separately, in order of appearance. Leave a blank line after each directive and after the caption.
- `<!-- sketch:NN/name param="value" k=3 -->` then `**Interactive N.k.** caption.` The caption tells what to do and what to look for.
- `<!-- code:lib/NN.js#region -->` prints the code between `//@region name` and `//@end`. Lines ending in `//#` are left out (instrumentation). Region names must be unique in the book: prefix them.
- `<!-- out:NAME -->` prints text returned by `figs/NN.js`.
- `<!-- play:ID title="…" text="…" ex="…" -->` is the playground's card.
- Fenced code: ```` ```prolog ````, ```` ```js ````, ```` ```text ````. Tables with `|`. Inline code in backquotes: all program text, goals, clauses.
- Links: `[text](lab:sketch?id=NN/name&param=value&k=3)`, `[text](lab:play?id=ID&ex=NAME)`. `§3.4` links itself.
- Self-check:
  ```
  > **Check N.k.** Question?
  > - (x) right option || why it is right
  > - ( ) plausible wrong option || what the mistake is
  ```
- Exercise: `> **Exercise N.k.** Question.` then `>` and `> :: Answer.` (The answer is folded away on the page and collected at the end of the chapter in the PDF.)
- Boxes: `> **Try it.** …`, `> **Careful.** …`.

## 6. Figures and interactives

The look is Kiln: white ground, black ink, one red accent for *what matters now*, 1 px rules, no rounded corners, no shading except `f-fill`, `f-fill2`, `f-sel`. A drawing is SVG text made with `V.*`; width 680, height as needed (`V.svg(h, body)`).

`V.text(x,y,s,cls,{a:'middle'|'end',size,act})`, `V.code` (monospace; all program text), `V.label` (small UPPERCASE heading; never program text), `V.rect(x,y,w,h,cls,{act,name,sw})`, `V.line(…,{arrow:true|'arm'|'ara'})`, `V.path`, `V.circle`, `V.chip(x,y,s,cls,{act})→{w,svg}`, `V.graph(nodes,edges,opts)`, `V.grid(x,y,rows,cols,size,cell,opts)`, `V.plot({x,y,w,h,series,xlab,ylab,xticks,yticks,…})`, `V.layout(tree,opts)`, `V.termTree(term,L,opts)`, `V.cw(s,size)` (width of code), `V.cut`, `V.wrap`. Read their code before use. In HTML of the playground, monospace is `var(--code)`; `--mono` is Arial in this design system. Classes: `ink mut acc hair dash dot f-ink f-mut f-acc f-fill f-fill2 f-paper f-sel b it mono lbl`; nothing else. In captions and messages say "filled", "shaded", "red", never "black" or "grey" (there is a dark theme). Nothing smaller than size 10. The drawing must not jump in height from step to step: size it for the largest step.

Contract of a sketch: see the head of `lib/book.js`. Pure functions: `draw` depends only on `{p, m, s, k, n}`. The model comes from the engine, not from a second implementation in the sketch. `say` states in one or two sentences what is shown *now* and why. Escape nothing yourself; `V.text` does it. Set limits so that no input can hang or flood the page (fuel, maximal sizes), and turn a wrong input into a clear message by throwing an Error.

Aim for a **wide variety**, at least five different kinds in each chapter:
stepper (the state of the machine at each step, complete), builder (the reader performs the algorithm's steps and is told what is wrong with a bad one), predict-then-reveal drill with several cases, explorer (edit an input, see the structure), race or comparison (two methods, counted work, a plot over size), map of a data structure that can be clicked, puzzle with a goal, disassembly beside state, timeline of a whole run. At least one lets the reader do by hand what the chapter's code then does. At least one shows where the naive method fails.

Every stepper has a static counterpart (a figure or printed trace of the whole run), because the PDF shows only one state.

## 7. The playground

A sandbox, not a demo: the reader writes programs or data of their own and looks at them from several sides. `Book.playground(id, { ch: N, title, short, examples, goals, mount(root) → { load({ex}) } })` with the helpers in `window.UI` (`el, esc, mini, editor, debounce, seg, store, svg, toast`). Model: `playgrounds/03.js`. It needs an editor or input, at least five examples each with a "Try it" sentence, three or four views in a `seg` switch, a Goals tab with four or five tasks that are checked by running the engine, limits on every run, errors with the line number, state kept through `store` under a key of its own. It must work at 390 px width.

## 8. Checks

`checks/NN.js` asserts: every number in the text, captions, exercises and answers; each worked example; the claim "A and B give the same result" on several hundred random cases with `L.rng(seed)` (compare against an earlier, simpler engine: chapter 1's `L.bottomUp`, chapter 3's `L.Machine`); that every playground example runs and every goal has a solution that passes. End with `console.log('checks/NN ok')`.

## 9. Working method

Write the engine and its checks first, then collect the numbers, then write the text around real output, then the sketches, then the playground. Before the first sketch, write the list of sections with, for each: the question, the new term, the example, the thing to do. When all commands of section 3 pass and you have looked at every picture, stop. Do not ask questions; decide and note the decision.

**Final report**, at most 12 lines: what the chapter contains, decisions that later chapters must know, problems in shared files, anything not verified. No file contents.

## 10. After the student's review

You get a report from a reader who saw only the pack. Decide every finding: apply it, or say in one clause why not. High findings are about your structure: change the structure, do not add a warning sentence. Do not remove what the report lists under "What worked". Then run everything in section 3 again. Final report: per finding number, one short phrase on what you did.
