---
Title: Diary
Ticket: CTK-CIRCUIT-003
Status: active
Topics:
    - frontend
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Building the law language of apps/circuit: two syntaxes, derived slopes, laws that come with their part."
LastUpdated: 2026-12-24T10:16:43.050333305-05:00
WhatFor: "What was done, what failed, and how it was found"
WhenToUse: "Reviewing or continuing apps/circuit/src/laws"
---

# Diary

The steps are in the order in which they happened. The work is on branch `ctk/circuit-syntax`, on top of PR #140 (`1b0de6c`).

## Step 1: A ticket and a design for both syntaxes

CTK-CIRCUIT-002 proposed a language for the laws of transistors and tubes, had a prototype, and asked three questions. The user answered the first: both syntaxes. This step made the second ticket and wrote down what to build before building it.

The prototype's laws cost 2 to 12 % more operations per try than those by hand. The design names a reason and a remedy: a slope for each of the three voltages that a law can name, and not for two.

### Prompt Context

**User prompt (verbatim):** "can you impement both? prob create a scond ticket and design document, and the implement, with each agent or so commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

Then w write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).      
 Commit and push the bsidian vault when done (go-go-parc vault)."

**Assistant interpretation:** Implement the infix and the Scheme syntax in `apps/circuit`, with a ticket, a design, commits on the way and this diary. Then a report in the vault, committed and pushed.

**Inferred user intent:** Laws of devices that a person can read and check against the paper they come from.

**Commit (docs):** `4c9795d` — "CTK-CIRCUIT-003: design of the law language with both syntaxes"

### What I did

- Created CTK-CIRCUIT-003 and its design document.
- Decided the two questions that the user left open, and marked both as mine: a part can bring its own law, and the extra operations are attacked in the derivation.

### Why

- Without laws that come with a part, nobody outside `src/laws` could use either syntax.

### What worked

- The prototype's measurements of CTK-CIRCUIT-002 were a baseline from the start.

### What didn't work

- No failures in this step.

### What I learned

- The hand-written laws had a third slope all along: `t` in the JFET and `dp` in the tubes are slopes with `V(a, b)`.

### What was tricky to build

- N/A, a document.

### What warrants a second pair of eyes

- Decision 6: the law is part of the part, and not an option of the compiler.

### What should be done in the future

- N/A

### Code review instructions

- Read the design document, decisions 3 and 6 first.

### Technical details

- Slope with u = du + dv, slope with w = dw − dv, because V(a, b) = u − w.

## Step 2: The text side

Two parsers, one tree, one set of checks and a printer. Nothing used the laws yet, so this could be tested by itself: every device in both syntaxes, and random laws through text and back.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (code):** `16a5bda` — "apps/circuit: laws of devices as text, in infix or as lists"

### What I did

- `src/laws/law.ts`, `infix.ts`, `scheme.ts`, `check.ts`, `print.ts`, `devices.ts`, `index.ts`.
- `test/laws.test.ts` (10 tests) and `test/laws-scheme.ts`, the four devices written in Scheme by hand.

### Why

- The hand-written Scheme file is what makes the comparison mean something. If the printer had made it, a mistake in the printer and its mirror image in the parser would cancel out.

### What worked

- All four devices give equal trees. 400 random laws survive both syntaxes.

### What didn't work

- `a list works from the left` failed with `4:3: this list is not closed`. The mistake was in the test: `(if (<= k 1) 2 3) ; why` was put in front of the closing parentheses on the same line, so the comment took them. A line end after the comment fixed it.

### What I learned

- An error at the opening parenthesis was enough to see the reason. An error at the end of the text would not have been.

### What was tricky to build

- The first expression that decides between the syntaxes could backtrack exponentially on a text of many comment lines. Now each line can match in one way only: `/^(?:\s|[#;].*\n)*\(/`.
- `-2` is a number in Scheme and a minus with a 2 in infix. Both give the tree of the infix text, so `(expt x -2)` and `x^-2` are equal.

### What warrants a second pair of eyes

- `check.ts` walks into each function where it is called, because whether a value depends on a voltage is decided by the arguments. The size is limited to 20,000 nodes.

### What should be done in the future

- N/A

### Code review instructions

- `node --conditions=ctk-source --test test/laws.test.ts` in `apps/circuit`. Start with the table of refusals: it has every message with its position in both syntaxes.

### Technical details

- `trials` and `steps` are in the text, so a device is one block.

## Step 3: Slopes, compared with differences

The walk that builds a law's currents and their slopes, over any arithmetic. The tests run it on numbers and compare with a central difference of four points, which knows nothing about derivatives.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (code):** `13b4e72` — "apps/circuit: the slopes of a law are derived while it is built"

### What I did

- `src/laws/arith.ts`, `functions.ts`, `derive.ts`, and `test/slopes.test.ts`.

### Why

- Differences are the only check that shares nothing with the rules. The text arithmetic in the last test shows what is built, operation by operation.

### What worked

- After the fixes below, all functions agree within 10⁻⁷ and the four devices within 10⁻⁶, at 300 random points each.

### What didn't work

- `TypeError: OPS[kind] is not a function`: the arithmetic on numbers takes its operations from the IR's table, which has no `div`. Added.
- `pos(V(g, s))^2: 0.001` and `Q at -2.1132917802315205, -7.310262443753891: 0.001`. Both are places where nothing flows. The derived slope there is the trace of 10⁻¹² S, and the difference is 0. The test now takes the trace off before it compares.

### What I learned

- A whole power above 8 went through the logarithm in the design, which gives almost 0 for a negative base: `V(g, s)^9` at −1.3 V would have been silently wrong. I saw it while fixing the test. All whole powers are products now, by squares, and that case is in the test.

### What was tricky to build

- A slope that is absent is `null`, and a slope can be 0. The prototype mixed them up with `x && y`, and only the tests over frequency saw it. `a slope that is absent is not a slope of zero` holds this down.
- A function's body sees its own arguments and the names defined before it, and not the arguments of its caller.

### What warrants a second pair of eyes

- `Calculus.power` for exponents that are not whole: it takes `max(x, 1e-30)`, so below 0 V it gives almost nothing and no NaN.

### What should be done in the future

- N/A

### Code review instructions

- `arith.ts` has all rules in one class. Then the last test of `slopes.test.ts`.

### Technical details

- The difference is (8 (f(d) − f(−d)) − (f(2d) − f(−2d))) / 12d. Its error falls with d⁴.

## Step 4: The compiler uses the laws

The stamp for time, the stamp for frequency, the checks of a netlist, `slopesOf` and `startOf` read a law. `src/devices.ts` is deleted, with the formulas, their derivatives, the table of parameters and the trial settings.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (code):** `661a4ce` — "apps/circuit: devices follow the laws in their text"

### What I did

- `netlist.ts`: one branch for every part with a law, before the switch over kinds. The rule for steps is chosen by `law.steps`.
- The knobs of a plane kernel follow from the slopes that a law has. There is no exception for tubes any more.
- `scripts/01-size.sh` compares operations, bytes and tries with a commit.

### Why

- Old and new laws side by side would have needed a rule for which one counts. The reference simulator in the tests is the independent copy.

### What worked

- All 24 circuits over time and all 24 over frequency, the compile tests and the random stages passed at the first run after the types were right.

### What didn't work

- `src/netlist.ts(707,26): error TS2304: Cannot find name 'tube'.` and the same at 715: two uses of the helper that I had deleted. Replaced by `law.steps`.
- The size. Three slopes per value were meant to bring back what the prototype had lost. They did not:

```text
a transistor that clips in its own feedback    192  196   +2.1 %
a fuzz of two germanium transistors            208  215   +3.4 %
a pair with a mirror                           363  378   +4.1 %
a field-effect transistor as a resistor         97  103   +6.2 %
a signal across all three, in both directions  308  331   +7.5 %
two field-effect stages                        220  231   +5.0 %
two triodes in a row                           259  285  +10.0 %
two pentodes in turn                           207  221   +6.8 %
```

### What I learned

- The bytes of the tubes fell by 10 % at the same time, because `softplus` needs one exponential and not two. A count of operations does not show that an exponential is about thirty of them.

### What was tricky to build

- `startOf` held every guess below 1.2 V, as a junction needs. A MOSFET needs more than that between gate and source, so the start now follows `steps` as well.

### What warrants a second pair of eyes

- `hasSlope` evaluates a law at 0 V with every parameter 1, and only asks which slopes are `null`. No number decides that.

### What should be done in the future

- N/A

### Code review instructions

- `git show 661a4ce -- apps/circuit/src/netlist.ts`, without white space (`-w`).

### Technical details

- Knobs of a plane kernel: `.u .w .gb .ga` as before, and `.gbw` and `.gau` for a control current that depends on the other voltage.

## Step 5: Constant factors leave the loop

The extra operations came from the order of the products. The slope of `Is * exp(x / VT)` was built as `(1 / VT * e) * Is`. The exponential is a value of the loop, it stands between two constants, and so neither of them could leave the loop.

A slope is now a pair of factors, one still and one moving. Products multiply them separately.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (code):** `7bde843` — "apps/circuit: still factors of a slope meet outside of the loop"

### What I did

- `Slope<N> = { still, moving }` in `arith.ts`, and every rule in terms of it.
- `LAWS` moved into `laws/devices.ts`, so that the small bundle needs the infix parser only. `dist/engine.cjs` went from 38.6 to 34.5 KB. It was 14.1 KB with the laws by hand.

### Why

- The optimizer could reorder products too, for all code. That changes the last bits of every kernel and is a larger change than this one.

### What worked

```text
a transistor that clips in its own feedback    192  194   +1.0 %
a fuzz of two germanium transistors            208  211   +1.4 %
a pair with a mirror                           363  370   +1.9 %
a field-effect transistor as a resistor         97   99   +2.1 %
a signal across all three, in both directions  308  318   +3.2 %
two field-effect stages                        220  223   +1.4 %
two triodes in a row                           259  271   +4.6 %
two pentodes in turn                           207  207   +0.0 %
```

- The mean number of tries per sample is equal in all eight, to three digits.

### What didn't work

- `what is built` failed, as it should: it lists the operations. The new list has `2 * B` as a value of its own, which is the point of the change.

### What I learned

- The number of slopes per value mattered less than I had written in the design. The order of the factors mattered as much.

### What was tricky to build

- A sum of slopes has to join both pairs first. It is still only if both sides are.

### What warrants a second pair of eyes

- More runs once per block now, for example 84 operations and not 56 for two pentodes. That is once per call, not per sample.

### What should be done in the future

- A timed run on uu. Everything here is a count.

### Code review instructions

- `scripts/01-size.sh` prints the table above in about ten seconds.

### Technical details

- (s, m) · (s′, m′) = (s · s′, m · m′), and `null` stands for 1.

## Step 6: A part brings its own law

`{ kind: 'M', law, a, b, g, v }`. The test has a MOSFET, the right way up and as a P-channel part, and a device that nobody sells, whose control takes a twentieth of the main current. The reference simulator gets the currents of both as plain functions.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (code):** `0c23d74` — "apps/circuit: a part can bring its own law"

### What I did

- `law` in `Part`, in `structure` (without its positions) and in `portable`.
- `test/own-law.test.ts`, and `device` in `test/reference.ts`.

### Why

- The second device is there for the two slopes that none of the four built-in devices has: a control current that depends on both voltages.

### What worked

- Both agree over time within 10⁻⁶ and over frequency within 10⁻⁵, at the first run.

### What didn't work

- No failures in this step.

### What I learned

- A plane kernel's knobs and the keys of `slopesOf` have to be the same set. The test compares them, and does not only look at the results.

### What was tricky to build

- The text of a law stands somewhere, and the tree has the positions for its messages. The key of a kernel must not know them, or the same law in two syntaxes would compile twice.

### What warrants a second pair of eyes

- A law may replace `Q`, `J`, `T` or `P`, and none of the kinds with a stamp of their own.

### What should be done in the future

- Capacitances in a law, and devices with more than three ends.

### Code review instructions

- `node --conditions=ctk-source --test test/own-law.test.ts`

### Technical details

- `N2: its law is for parts of kind M` and `R2: a part of kind R cannot have a law` are the two new refusals.

## Step 7: Breaking it on purpose

A list of 43 mistakes, each made in a copy of the application, to see whether the tests notice. The first run looked good and was not. It reported 3 of 43 as missed, but three more had only run out of time, and my script had counted that as noticed.

Two tests came out of it. After them, 42 of 43 are noticed. The shaders were run as well, because the stamp for small signals had changed.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (code):** `38784cc` — "apps/circuit: document the law language, and test values and steps"

### What I did

- `scripts/02-break-on-purpose.mjs` and `02-places.mjs`. Result: `sources/02-break-on-purpose.txt`.
- Two tests: `a power has the value of a power`, and `steps suit the law: a gate that jumps does not creep`.
- README: a section on a device of one's own, with a program whose output I checked. The gate expects 127 tests.
- `npm run test:gpu`: all 24 circuits pass on GLSL and WGSL.

### Why

- The tests of the slopes compare a slope with differences of its own value. A power that is wrong, and differentiated consistently, passes them.

### What worked

- Copies in a temporary directory, three or four at a time. The working tree is never touched.

### What didn't work

- The first run took 7 min 32 s. For `an odd power loses a factor`, `a negative power is a positive one` and `a negative exponent loses its sign`, the tests of the laws passed, and the older tests were stopped after three minutes. The script printed `noticed … stopped after three minutes`. It now says `undecided`, which counts as not noticed.
- `full steps are small ones` was missed: a sine moves so little between samples that small steps are enough. The new test lets the gate jump by 5 V. Mean tries per sample: 2.12 with full steps, 4.87 with small ones.
- `there is no limit on the size` was missed because the break was none: it raised the limit, and the test's law is above the raised one, too. Replaced by a break that does not count copies.
- `browserType.launch: Executable doesn't exist at …/chromium_headless_shell-1255/…`. Playwright wants build 1255, and 1254 is installed. `CHROME=…/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell` runs the test without a download.
- The position in the README's example of an error was a guess, `5:14`. The program says `5:19`.

### What I learned

- An outcome that means "I do not know" needs a name of its own, or it is read as success.

### What was tricky to build

- N/A

### What warrants a second pair of eyes

- The place that is still missed: the sign of the trial slope with `V(g, a)` in the stamp for small signals. The line is unchanged from PR #140. It only takes part in the choice of pivots, and no example circuit depends on it.

### What should be done in the future

- `test/random.test.ts` takes 82 s of the suite, next to 22 s for all circuits. It could be split.

### Code review instructions

- `node scripts/02-break-on-purpose.mjs 4 power` runs only the breaks whose description has "power" in it.

### Technical details

- Tests of the laws first, the older ones only when those see nothing.

## Step 8: The gate

The checkpoint, narrowed to what the change reaches. Nothing depends on `apps/circuit`. The plan had selected 110 items only because the table of suites changed, by one number.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (code):** `38784cc`, as in Step 7

### What I did

- `npm run gate -- checkpoint --base 1b0de6c95070f2c29ff657c6f82edb0191a90ffd --suites test/apps/circuit,typecheck/apps/circuit,test/tools/gate,typecheck/tools/gate`

### Why

- AGENTS.md: a change that reaches no shared compiler code gets a narrowed checkpoint.

### What worked

- `PASS checkpoint ctk/circuit-syntax (r12461) on tree 1e58bc98f8f11267 after 1:00: 59 items, 59 run`. `apps/circuit`: 127 tests with checks off and 127 with checks on, on x86-64 and on AArch64. Full text in `sources/04-checkpoint.txt`.

### What didn't work

- No failures in this step.

### What I learned

- N/A

### What was tricky to build

- N/A

### What warrants a second pair of eyes

- The verdict is narrowed. It says nothing about the other workspaces, which this change does not reach.

### What should be done in the future

- Speed was not measured. `tools/bench/uu.sh` with `apps/circuit/test/bench.ts` would answer whether 0 to 5 % more operations can be seen in time.

### Code review instructions

- N/A

### Technical details

- N/A

## Step 9: The report in the vault

A deep dive in textbook style, with a MOSFET that is followed from its formula to the loop. Committed and pushed in the go-go-parc vault, without the unfinished reports of other tickets that are in the same folder.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Commit (vault):** `c459062` — "Project report: CTK-CIRCUIT-003, where the slope of a transistor comes from when nobody writes it down"

### What I did

- `Projects/2026/12/24/PROJECT REPORT - CTK-CIRCUIT-003 - Where the slope of a transistor comes from when nobody writes it down.md`, with two figures, their data and the program that draws them in `_assets/`.
- `scripts/03-traces.mjs` prints the numbers of the examples: Newton's loop with and without the slope, and the operations of one law. For the operations before Step 5 it was run on commit `661a4ce`.

### Why

- The two lists of operations show the reason for Step 5 better than a description.

### What worked

- With a slope of 0 the loop goes back and forth between −3.5 V and 68.5 V and never ends. This says why a slope is needed at all.

### What didn't work

- A line of the prototype was quoted from memory in the draft. The records have only `x && y`, so the report says only that.

### What I learned

- N/A

### What was tricky to build

- N/A

### What warrants a second pair of eyes

- The report says that nothing was timed. Counts and bytes only.

### What should be done in the future

- See the open tasks.

### Code review instructions

- N/A

### Technical details

- `node --conditions=ctk-source scripts/03-traces.mjs APP`, with the path of `apps/circuit`.
