---
Title: Diary
Ticket: CTK-JS-035
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:51:53.925390872-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the boundary for indexed

I created the five tickets and wrote their designs first. The key question is whether a small project-local graph can make a useful semantic restriction explicit before lowering loses it.

### Prompt Context
**User prompts (verbatim)**

ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)

and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on

explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Build, evaluate and publish each of the five approaches. Have agents document their own investigations.

**Inferred user intent** Identify which local abstractions help an engineer reason about correctness and performance.

### What I did
Read the previous comparison at c11e22a, the pinned program, cost tables and apps/js/runtime/keys.rtq ForInNext, runtime/objects.rtq GetProperty, src/whole.ts get_keyed. Created the study with docmgr.

### Why
The 030 edges table charges 13,542 JSGetKeyed calls to pushStartGenericElement and 12,024 to exports.createElement. The competing solution is the existing generic read. Check fallback under deletion, a getter and a changed prototype.

### What worked
The previous ticket left the profile, native host inputs and six-render Node oracle available. The compiler already supports a separate enumeration pass.

### What didn't work
No setup failure.

### What I learned
The precise extraction boundary is `ForInNext(o,i,keys) → key; JSGetKeyed(o,key) → value`.

### What was tricky to build
The position is a candidate descriptor number. Re-read the current map at the read. Require a matching descriptor name and an own data field. Use the existing representation-aware field loader. Hidden names, inherited names, numeric keys and deleted or redefined properties can break the correspondence. Fall back to one ordinary keyed read on every miss. Never move the read across a call.

### What warrants a second pair of eyes
Review the preservation of effects, metadata and the generic path. Distinguish static recognition from a dynamic hit.

### What should be done in the future
Implement the region, run the focused comparison and review the generated cost.

### Code review instructions
Begin with design-doc/01 and inspect the cited code. Runtime and compiler integration are coordinated in the same worktree.

### Technical details
The baseline policy is `ssrEnumeration: 'separate'`. Heavy jobs are serialized through batch.

## Step 2 — Compare native work and publish the study

I integrated `indexed` with the shared option, reviewed the focused differential and published the intern report in go-go-parc. The policy stays disabled by default.

### Prompt Context

The verbatim request is in Step 1. I interpreted the request for an intern explanation as a requirement to trace a concrete source operation through selection, verification and emission.

### What I did

I compared `apps/js/src/ssr-indexed.ts` with `whole.ts` and the `indexed.counts` evidence under CTK-JS-035/sources.

### Why

Using the same six-render input, profile and enumeration policy lets us isolate the effect of selection. Separate process totals also capture changes in allocation and collection.

### What worked

The differential matched Node. The full workload returned `51078 891038458` with 429,905,960 instructions against 432,447,193. `npm run check -w apps/js` passed after integration.

### What didn't work

While generating the harness with `python3 - "$A" "$D" <<'PY'`, nested delimiters ended the input early with `zsh:42: parse error near 'done'`. I used sed and a separate END delimiter. `batch bash "$A/scripts/13-compare.sh" base indexed props output scan` reported `aborted before dispatch`. I retried with the literal ticket path and included dispatch. Both the isolated series and the combined invocation completed.

### What I learned

The pass selected 14 static reads. During six renders `exports.createElement` made 10,824 calls to `SSRGetEnumerated` and the same number to `LoadField` through it. Its remaining ordinary keyed calls numbered 1,200. The dynamic calls through the specialized helper all reached the field loader. This is a property of the measured workload. The mutation and inherited-property cases deliberately require the fallback.

### What was tricky to build

The position is a candidate descriptor number. Re-read the current map at the read. Require a matching descriptor name and an own data field. Use the existing representation-aware field loader. Hidden names, inherited names, numeric keys and deleted or redefined properties can break the correspondence. Fall back to one ordinary keyed read on every miss. Never move the read across a call.

### What warrants a second pair of eyes

Check the descriptor after a mutation between enumeration and access.

### What should be done in the future

Retain speculative bailout behavior before attempting the next keyed site.

### Code review instructions

I compared `apps/js/src/ssr-indexed.ts` with `whole.ts` and the `indexed.counts` evidence under CTK-JS-035/sources. Compare the graph in design-doc/01 with the supported and rejected cases in scripts/.

### Technical details

Design a4ccc73, implementation 79f702d, integration 80ca679. Vault commit 113b865 under `Projects/2026/12/12`. I verified the remote tree and fast-forwarded the local vault. The compiler commits remain local.

`batch bash "$A/scripts/11-cases.sh" 5 8` exercised the focused cases. A is the CTK-JS-035 ticket path. The two measurement commands were `batch bash ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/scripts/13-compare.sh base indexed props dispatch output scan` and the same command with `indexed+dispatch+output+scan` alone. The latter used 377,307,951 instructions. See CTK-JS-035 design-doc/02 for the accounting and scope.

## Step 3 — Time React SSR and inspect compiler cost

The combined policy reduced median process time by 10.50% across 200 renders. The six-render instruction result had indicated a larger percentage. The runs differ in workload size and metric.

### Prompt Context

**User prompts (verbatim)**

> did you run proper execution timing? or just instruction count?
>
> do oit
>
> just react-ssr, right
>
> how long is it going to take do you think?
>
> what are the compile durations, that would also be interesting to look at, and memory usage, if you are abl eto measure that?

**Assistant interpretation** Time just React SSR against Node and record compiler duration and available memory evidence.

**Inferred user intent** Determine whether the instruction saving affects elapsed time and how much compilation costs.

### What I did

I applied the benchmark-only configuration recorded in scripts/15-timing.patch to 7c3c283. Each policy has a distinct compile kind and file name. The full series shares one training run of two renders with 50 rows. The measured workload has 200 renders with 200 rows. The scheduler preview listed only js/react-ssr. The harness adds its own empty startup calibration.

### Why

Timing every build in one request keeps the machine and workload fixed. One compile per configuration supplies a stage breakdown without repeated builds.

### What worked

Request r4705 on tree 5a99374046be49c7 passed in 5m16s. On uu CPU 15 each configuration returned 51078 891038458. Read sources/timing/js035-039-ssr.md for the stage breakdown and .json for all three rounds. The combined configuration includes indexed, dispatch, output and scan.

| Build | Median process ms | Compile s |
|---|---:|---:|
| Node 22.23.5 | 352.66 | included in execution |
| Separate enumeration | 1300.99 | 32.42 |
| Indexed | 1296.75 | 33.09 |
| Props | 1396.28 | 33.06 |
| Dispatch | 1299.86 | 33.23 |
| Output | 1238.36 | 31.77 |
| Scan | 1236.02 | 31.99 |
| Combined | 1164.37 | 34.32 |

### What didn't work

The first invocation of the command below failed with `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'`. The same command outside the sandbox used the shared lock and submitted successfully.

### What I learned

The combined process took 3.30 times Node's wall time. The harness's startup-adjusted ratio was 3.67. It uses Node's internal compile-and-run timer and native wall time, subtracting the matching empty measurement from each. The indexed and dispatch differences are small compared with the ranges of the rounds. Props regressed 7.32%.

### What was tricky to build

The harness normally shares compilation across native profiled builds. Both sameKind and the compiled path must distinguish the new configurations. I reversed the temporary patch after upload and verified it still applies.

### What warrants a second pair of eyes

The build job's sampled peak RSS was 6,352,100 KiB over 281 samples. Timing peaked at 308,412 KiB over 32 samples. Each sums the job's process tree including harnesses. Sampling can miss peaks and shared pages can count multiple times. Individual builds cannot be ranked by memory here.

### What should be done in the future

Investigate register allocation first for compile cost. It consumed 13.559 s of 34.316 s combined. Each compile was measured once, excluding training and capture. Build order and garbage collection can affect differences.

### Code review instructions

Review tools/bench-js/js.ts compileBuilds and tools/bench-js/render.ts jsRunTime. The JSON includes branches in the total even though the generated Markdown omits its column. The scheduler resource query below produced sources/timing/usage.json.

### Technical details

```sh
A=$(echo ttmp/2026/12/12/CTK-JS-035--*)
git apply "$A/scripts/15-timing.patch"
batch env OUT="$(realpath "$A")/sources/timing" tools/bench-js/uu.sh js035-039-ssr --workloads react-ssr --builds node,ssr-base,ssr-indexed,ssr-props,ssr-dispatch,ssr-output,ssr-scan,ssr-combined --rounds 3
git apply -R "$A/scripts/15-timing.patch"
npm run -s gate -- db "SELECT id,family,state,host,started_at,ended_at,peak_rss_kb,samples,peak_procs FROM jobs WHERE created_for='r4705' AND tree LIKE '5a993740%' ORDER BY started_at" --json
```
`git diff --cached --check` flagged trailing whitespace at js035-039-ssr.state.txt:4. I stripped the trailing space and repeated the check.

## Step 4 — Connect an executed comparison to two TurboFan compilations

I revisited the remaining gap after r4705. The earlier ticket's renderElement site file has zero TurboFan graphs. A filtered capture gave two successful compilations. Examining their value edges identified a specific optimization common to both, together with a separate property access that changed after deoptimization.

### Prompt Context

**User prompts (verbatim)**

> do you think we can get there, or do we need to really rethink things bottom up? is there some fundamental compiler approach or passes that v8 does that explain this discrepancy?

> you can look at `/Downloads/Inside V8.zip as well, which should contain a textbook about V8, which might give you some insight.

> write a detailed analysis  report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Compare compiler architectures using the measured renderer and the supplied textbook. Publish the complete article.

**Inferred user intent** Choose between targeted improvement and structural change based on evidence about generated code.

### What I did

I read book.json directly from Inside V8.zip and checked its Node version. I inspected the combined Callgrind profile, the 029 stage capture, the 023 optimization trace, the 027 site joins and the 035 timing records. I used the existing cost parser and the phase query from 027 as starting points. Node's `--v8-options` reported the filter and trace flags. From the worktree root, with A naming the CTK-JS-035 ticket, I ran the following.

```sh
python3 "$A/scripts/16-residual.py" > "$A/sources/residual.txt"
batch bash "$A/scripts/17-v8-switch.sh"
python3 "$A/scripts/18-phases.py" > "$A/sources/v8-switch.txt"
```

### Why

A phase name in the book does not prove the phase affects this function. The last graph alone cannot tell us where multiple checked values became one. Direct capture also preserved both compiled versions.

### What worked

The filtered Node run printed `51078 891038458`. Both JSON graphs decoded. The extractor joins all 21 bytecodes by origin to Word64Equal and checks for one shared CheckInternalizedString. The same value reaches inlined endChunkForTag. At 1386 an explicit early exit became a named load, then a map check and a field load. The combined caller total agrees exactly with 029, which separately attributes 208,764 equality calls to the switch.

### What didn't work

`ls -d ttmp/2026/12/{11,12}/CTK-JS-0{2,3}*` produced `zsh:1: no matches found: ttmp/2026/12/11/CTK-JS-03*`. I used find. `ls tools/trace-repl` returned `ls: cannot access 'tools/trace-repl': No such file or directory`. The stored archives are in the tickets. Web lookup of the raw Node tag and Chromium code returned “is not accessible via this tool”. I used the V8 team's published articles and the exact-version executable. An exploratory `python3 -` expression `next(iter(v))` on the empty events collection raised `StopIteration`. A subsequent `o.get('site','').endswith('@1231')` raised `AttributeError: 'NoneType' object has no attribute 'endswith'`. I used exact site keys and nullable lookups. A first address filter removed a numeric mask from the assembly excerpt. I kept eight-digit values and regenerated the extract.

### What I learned

V8 TFLoadElimination reduces the count of internalized string checks from 21 to one. CTK already performs comparable reuse for eligible switches but wholeFunction excludes this one from speculation.

### What was tricky to build

The V8 comparison slot is shared. Match each bytecode offset and follow its value inputs. CTK's 029 address map belongs only to its own executable. For the combined binary I read aggregate edges independently.

### What warrants a second pair of eyes

Phase records show static transformations. The trace run uses synchronous compilation and does not measure speed. The 200-render timing, six-render CTK counts and separate V8 capture remain distinct.

### What should be done in the future

Try a pure guarded comparison region with the original slow path and measure it separately before broad changes to exception lowering.

### Code review instructions

Inspect scripts/16 through 18 with sources/residual.txt and sources/v8-switch.txt. Raw archives stay under ignored scripts/work directories. Code paths in apps/js/src/whole.ts, narrow.ts and inline.ts explain independent restrictions.

### Technical details

The Node 22.23.5 binary embeds V8 12.4.254.21. The second graph records an origin from node 408 to CheckMaps 544 and LoadField 545. The first graph's node 408 instead exits. Verify those origins independently within each compilation.

## Step 5 — Publish the full analysis and its decision criteria

I wrote design-doc/03 and published the same article body under `Research/2026/12/12/ARTICLE - Can a native JavaScript compiler catch V8 on React SSR.md` in go-go-parc. The report relates the new graph evidence to the 200-render timing and proposes a discriminating first experiment.

### Prompt Context

See Step 4 for the verbatim request. I interpreted the article as an independent technical explanation of what the compiler comparison establishes and what remains uncertain.

### What I did

I checked each time boundary against the raw JSON and `tools/bench-js/render.ts`, grouped native counts by attribution level and included three diagrams, counterexamples and a reproducibility section. I related the ticket report to the evidence and compiler source.

### Why

A net instruction count does not establish the time saved by a specific compiler pass. The article distinguishes evidence of an optimization in a graph from causal speedup in an isolated benchmark.

### What worked

The note has 13 numbered sections and 79,690 bytes of body text. The YAML parsed, all nine vault links resolved and the article body matched the ticket copy. `git ls-remote origin refs/heads/main` confirmed vault commit `96ce982208c23f3c41a91bfc62c30204114eb1f1`. Only the new note was staged. The two untracked research artifacts in November were untouched. `docmgr doctor --ticket CTK-JS-035 --stale-after 30` passed.

### What didn't work

The initial draft gave 1.67 s for the remaining baseline compile stages by subtraction of rounded figures. Summing the raw stages gave 1680.5 ms. I corrected the draft to 1.68 s before publication. `ls ../../go-go-parc/Research/2026/12` returned “No such file or directory”. The dated path was new and I created it when adding the note.

### What I learned

Both versions share one checked subject across the switch and inlined endChunkForTag. Later feedback changed an adjacent named access. These are separable optimization questions.

### What was tricky to build

Preserving provenance for the six-render archive and the timed process required two tables and explicit descriptions of which metric each could support.

### What warrants a second pair of eyes

The first-write representation hypothesis remains unverified. The planned local fallback must preserve cleanup and keep comparison inputs live without replaying effects.

### What should be done in the future

Use the ordered experiments and counterexamples in sections 10–12. No production compiler changes or new timing jobs were made during this analysis.

### Code review instructions

Start with the per-site table in section 4, then compare section 5 with `sources/v8-switch.txt`. Review the exact script outputs from commit `1b972ed`.

### Technical details

The vault is on main at the verified publication hash. The compiler work stays local.
