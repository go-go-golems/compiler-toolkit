---
Title: Repeated evacuation of Acorn’s feedback vector
Ticket: CTK-JS-024
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/gc.rtq
      Note: ScanDirtyCards overlap handling
    - Path: repo://apps/js/test/gc.test.ts
      Note: Single visit and root survival
    - Path: repo://ttmp/2026/12/11/CTK-JS-024--acorn-remainder/scripts/03-diff.py
      Note: Callgrind and IR comparison
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:16.943164216-05:00
WhatFor: ""
WhenToUse: ""
---

# Repeated evacuation of Acorn’s feedback vector

## Gate

The initial plan measures the clean base. Replan after editing apps/js and select only reached suites on x64 native. Compare checksums locally and request one remote timing for comparison with the existing main measurement. Correctness gates the change. Speed is reported separately.

```

> gate
> node tools/gate/bin/gate.ts plan checkpoint --base origin/main

config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan checkpoint on tree 095505fe8db0 against origin/main: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: none
  request 1: checkpoint worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
```

## Why profiled parsing slowed down

On uu, Track C moved profiled acorn-parse from 2,142 to 5,093 ms native and 4,611 to 11,453 ms Wasm. CTK-JS-018 recovered part of this. Its integration diary (log/04, lines 205–235) gives 3,103 and 8,501 ms, respectively. Those historical measurements use eight parses and a final tree traversal. The local experiment uses one full parse and the same traversal, so the ratios need not coincide.

**The collector repeatedly visited the same large array.** Each inlined copy of a named access gets its own cache (apps/js/src/inline.ts:25,253). The compiler places those entries in a single image FixedArray, four words per entry (apps/js/src/whole.ts:1172–1189). The collector records writes in cards of 512 bytes (apps/js/src/rtq/gc.ts:45,156–166). Before this change it started at the first overlapping object on every dirty card and visited every tagged field of that object. An array of S slots intersecting D dirty cards incurred S × D slot visits per collection. The number of collections stayed constant.

## Evidence

Run these commands separately from the repository root. Script 01 uses the benchmark's pinned Acorn 8.17.0, trains on two parses of React production, then shares the listing, profile and Node checksum across builds. Script 02 archives the compiler and matching dependencies at each revision. The first parent of the integration merge isolates Track C from Tracks A and B. Script 03 joins Callgrind self counts with the compiler's symbol table and compares operation counts before mid optimization.

```sh
s=ttmp/2026/12/11/CTK-JS-024--acorn-remainder/scripts
bash "$s/02-count.sh" before
bash "$s/02-count.sh" after
bash "$s/02-count.sh" main
python3 "$s/03-diff.py" before after main
```

| Local x64, one parse | Before 9931fdd | After 6584582 | Main 08bafb2 |
|---|---:|---:|---:|
| All instructions | 4,941,254,717 | 13,402,935,994 | 7,092,995,823 |
| CollectGarbage self | 471,210,339 | 2,031,729,424 | 818,881,195 |
| EvacuateImageSlot self | 1,917,325,692 | 8,850,481,294 | 3,168,973,030 |
| Collections | 26 | 26 | 26 |
| Image slot visits | 78,240,650 | 390,214,966 | 147,696,343 |
| Ordinary slot visits | 7,240,034 | 7,243,433 | 7,245,051 |
| Named load, named store and global load sites in tjs | 3,717 | 8,872 | 6,184 |
| pp.readToken self, direct entry | 11,784,191 | 119,870,302 | 11,471,490 |
| pp.readToken tjs / direct mid operations | 74 / 1,191 | 974 / 12,813 | 1,230 / 9,414 |

The two GC functions gained 8.494 billion instructions against 8.462 billion overall. On main they still account for 1.599 billion of the 2.152 billion excess. They come from rtq and have no tjs. Their mid sizes stayed at 1,538 and 446 operations respectively. The parser functions did grow. For example pp.readToken gained 57 runtime calls in tjs and 1,527 i64 loads in mid across Track C, but its self count has already recovered on main. The site counts indicate vector growth, not exact array lengths, since a site may own several entries. Callgrind counts visits across the whole image.

The CTK-JS-021 branch diff against origin/main removes the profile restriction on double elements in src/ics.ts:359–409 and src/whole.ts:318–325,833–837 and changes store boxing. That addresses keyed accesses. It does not explain the measured increase in image visits. The counts identify the repeated work directly, so no feature ablation was run.

## Decision and test

For the collector's existing ordered image layout, ScanDirtyCards now remembers the end of the last object it scanned (apps/js/runtime/gc.rtq:224–249). When the first object of a card starts earlier, resume at that end. This still visits any following object on the card. Keep the card marked in this case because EvacuateImageSlot (lines 213–222) may already have renewed the mark for a surviving pointer. Otherwise clear it as before. Each object is visited at most once per collection. A conservative mark may cause extra work in another collection.

Reducing the inlining budget would sacrifice useful specialization and leave the same cost for large arrays created without inlining. A cursor in the existing loop needs no new metadata, changes no dispatch policy and works for all image objects.

The test in apps/js/test/gc.test.ts:219–239 puts two heap pointers one card apart in an image array. It counts one visit to the first slot and verifies both values after a second collection. The focused run passed. Both kernel checksums matched Node before and after.

```sh
node --conditions=ctk-source --test --test-name-pattern='two dirty cards' apps/js/test/gc.test.ts
PROGRAMS='sched nbody' bash "$s/02-count.sh" main fixed
```

| Kernel at benchmark ign size, compiled natively | Main instructions | Fixed instructions |
|---|---:|---:|
| sched, 40,000 | 15,485,959 | 15,486,009 |
| nbody, 4,000 | 34,307,978 | 34,295,244 |

The 50 additional sched instructions were entirely in host code (index +40, _dl_new_object +4, strlen +20, strcspn −14). These counts measure work at the stated sizes, not wall time.

## Acorn with the fix (added after review)

`PROGRAMS=acorn-parse bash "$s/02-count.sh" fixed`, then `python3 "$s/03-diff.py" main fixed`. The output matched Node.

| Local x64, one parse | Main 08bafb2 | Fixed |
|---|---:|---:|
| All instructions | 7,092,995,823 | 3,211,166,916 (−54.7%) |
| CollectGarbage self | 818,881,195 | 84,430,960 |
| EvacuateImageSlot self | 3,168,973,030 | 21,602,817 |
| Collections | 26 | 26 |
| Image slot visits | 147,696,343 | 913,078 |

This is also below the 4,941,254,717 instructions from before Track C.

## Timing on uu (r4536)

Three rounds, medians in ms, ours-pgo. Main is CTK-JS-018's r4260, a separate run. All checksums matched. Data in `sources/timing/`.

| Program | Main | Fixed | Change | Ratio to Node |
|---|---:|---:|---:|---|
| picomatch-many | 10,591 | 6,866 | −35.2% | 21.2 → 13.5 |
| acorn-parse | 3,103 | 2,167 | −30.2% | 6.2 → 4.5 |
| react-ssr | 2,805 | 2,126 | −24.2% | 7.2 → 5.3 |
| semver-many | 9,393 | 8,545 | −9.0% | 12.8 → 12.4 |
| splay | 1,032 | 1,210 | +17.3% | 1.91 → 1.85 |

Splay is slower in absolute terms, but Node's own splay was 21.4% slower in this run and noisy, so this comparison cannot show a regression or rule out a small one. Its Wasm build went from 3.32 to 3.53 times Node. Navier-stokes moved the same way (+6.9%, Node +7.6%). Acorn on Wasm gained only 6.2% (8,501 to 7,975 ms); why is open.

The two commands below failed on 2026-12-11 because the laptop's ssh-agent was frozen. They were resubmitted as r4518 and r4536, the timing with the builds node, ours-pgo and ours-pgo-wasm.

## Remote validation

The changed plan reached these eight x64 suites. The baseline for the one timing request is CTK-JS-018's r4260 (sources/integration/timing/js018i-after-p.json). Its diary lines 80–104 identify ff1540c plus ticket files. `git diff --stat ff1540c origin/main -- apps packages tools/bench-js tools/bench` was empty. This comparison uses separate runs and the same three rounds and builds.

```sh
npm run gate -- checkpoint --base origin/main --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs --arch x64
OUT=ttmp/2026/12/11/CTK-JS-024--acorn-remainder/scripts/work/results tools/bench/uu.sh js024-acorn bench-js --rounds 3 --builds node,ours,ours-pgo,ours-wasm,ours-pgo-wasm --workloads programs
```

Both commands exited 2 with `gate: no forwarded socket from manuel@uu.local after 15 s:`. Neither reached submission. There is no request ID, checkpoint verdict or post-fix timing. The local test establishes one visit per object in the reproducer. It does not measure the speedup on Acorn.

## Later

- Run the two commands above when SSH forwarding works to establish correctness and the actual change in elapsed time on uu.
- Revisit the remaining non-GC difference only if timing still shows a regression. The local comparison leaves about 0.55 billion instructions outside the two GC functions.
