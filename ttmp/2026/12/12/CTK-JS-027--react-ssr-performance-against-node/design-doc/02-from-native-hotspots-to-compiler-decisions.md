---
Title: From native hotspots to compiler decisions
Ticket: CTK-JS-027
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T12:01:43.031734802-05:00
WhatFor: ""
WhenToUse: ""
---

# From native hotspots to compiler decisions

**Several recurring operations dominate the remaining work.** Open the [interactive breakdown](../sources/hotspots.html) locally. The first panel shows the CPU profile. Expand a runtime operation in the second to find its callers. The third shows the effect of one change on each caller.

## How concentrated is the cost?

The production filter reduced the wall-time ratio to 4.77 on uu. This report profiles the same code on the development host. The [flat perf profile](../sources/hotspots.tsv) covers 200 renders, including startup and the driver. The percentages weight each sample by its event period. There were 1,497 samples of user cycles, none lost, two unresolved. The top ten symbols together represent 41.25% of cycles. Small rank differences among the runners-up are unlikely to be informative at this sample count.

| Function executing at the sample | Samples | User cycles |
|---|---:|---:|
| GenericStrictEqual | 206 | 13.79% |
| retryNode | 61 | 4.10% |
| GetProperty | 54 | 3.62% |
| RegExpMatchAt | 46 | 3.05% |
| renderElement | 45 | 3.01% |

One source function can look cheap because almost all its work happens in callees. For instance, pushStartInstance accounts for only 0.81% of sampled cycles directly, yet it is the largest caller of strict equality. Conversely, the same array growth code serves output chunks and temporary lists. A flat view alone cannot tell us which arrays to eliminate.

The second view uses **six renders and executed instructions**. Callgrind counts instructions inside a call including its descendants. Script 16 checks reachability in the measured call graph before summing these four entry points. No selected entry reaches itself or another selected entry. That makes the four rows disjoint in this run.

| Operation | Calls | Inclusive instructions | Share of 544.27M |
|---|---:|---:|---:|
| ForInEnumerate | 18,396 | 99,202,550 | 18.23% |
| GenericStrictEqual | 1,053,072 | 92,849,676 | 17.06% |
| ArrayPrototypePush | 46,874 | 43,213,033 | 7.94% |
| RegExpMatchAt | 84,651 | 17,068,852 | 3.14% |

Together these account for **46.36%**. They include useful work that V8 must also perform. They do not explain 46.36% of the wall-time gap. For example, a faster enumeration path may still need to read every property. We cannot add GetProperty's inclusive cost to this table because the call graph can reach JavaScript again through that helper.

## Follow a comparison all the way down

React chooses a formatting context from the HTML tag (`react-ssr200.js:902`). A switch begins with "noscript", "select" and "svg". The following is an observed path through the [joined stages](../sources/switch.txt) and [trace-repl site records](../sources/getChildFormatContext.json).

~~~text
getChildFormatContext#0f67a7df40d2@10    TestEqualStrict a1, [3]
    │
    ├─ V8   feedback slot 3   InternalizedString
    │       CheckInternalizedString #324
    │           ├─ Word64Equal #25  with noscript
    │           ├─ Word64Equal #33  with select
    │           └─ 12 more word comparisons use the same checked value
    │
    └─ CTK  strict_eq → generic_compare → call GenericStrictEqual
            inline → simplify → gvn     call remains
            x86-64 direct body, first arm of the switch
              mov esi, 273553         tagged noscript literal
              ...                     save four live values
              call 0x329e0            at 0x13117d
              ...                     reload two live values
              test eax, eax
              jne ...
~~~

An internalized string is the canonical object for its text. With two such strings identity answers equality. V8's graph has 14 word comparisons using **one checked value**, verified by following their value inputs in the last graph phase. The 16 strict comparisons in the function include two other sites. Counting tests without inspecting their inputs would overstate this pattern. The trace does not establish the same graph for pushStartInstance or pushAttribute. V8 JSON decoding failed on those larger captures.

CTK specializes numeric comparisons at `apps/js/src/whole.ts:867–873`. The string case falls into generic_compare. At `src/lower.ts:268,370`, strict_eq selects the runtime builtin. The trace still contains this call after inlining, simplification and global value numbering (gvn). The call includes volatile saves and reloads. GenericStrictEqual itself handles small integers, boxed numbers and heap objects before reaching StringEqual (`runtime/generic.rtq:512–542`, `runtime/strings.rtq:301–321`). The [sampled disassembly](../sources/equality.asm.txt) shows the tag tests and the call at 0x32bc3. Individual event addresses can skid past the operation responsible for a stall.

I correlated the 200-render trace with the separate six-render binary manually using the function, literal 273553 (0x42c91), switch order and resolved call target. Callgrind records **9,942 calls and 904,722 descendant instructions** at 0x13117d. The next call at 0x131199 has the same counts. These addresses belong to this binary only. Two CTK copies of the operation occur in the stage dump. Counting both as executions would be wrong.

## What the experiment establishes

Script 12 changes only a private copy of GenericStrictEqual. It checks that both values are internalized one-byte or two-byte strings, then compares identity. Other values follow the existing path. An unconditional pointer comparison would fail for equal strings with different storage and for some numbers. The existing StringEqual already exploits canonical strings, but the new branch runs before the general type dispatch.

| Caller | Original comparison Ir | Experimental Ir |
|---|---:|---:|
| pushStartInstance | 33,476,802 | 15,426,516 |
| renderElement | 19,636,536 | 9,334,368 |
| pushAttribute | 19,015,020 | 8,728,104 |
| getChildFormatContext | 12,568,764 | 5,740,056 |
| retryNode | 1,409,382 | 2,135,850 |

The first four account for 91.22% of comparison instructions. Training recorded mostly string operands there. The shortcut reduced calls from GenericStrictEqual to StringEqual from 975,816 to 4,800, while all 1,053,072 outer calls remained. The total went from 544,265,383 to 497,478,107 instructions, down **8.60%**, with the same output `51078 891038458`. This is one workload and one instruction experiment. No production change or new wall-time claim follows from it.

**Next compiler experiment.** Start with repeated strict tests of the same value against known canonical literals. Use the existing generic path unless the compiler can prove the literals canonical. Check the variable once on a dominating path, reuse that fact for later comparisons of the same SSA value, and keep ordinary string content comparison on a miss. A profile reporting “string” alone is insufficient. Inspect generated code for a shared check, fewer helper calls and fewer live-value spills. Include a dynamically formed equal string and the mixed-type retryNode case. The simpler runtime branch is a useful baseline but penalizes some callers.

The next independent questions are whether we can reuse key lists across unchanged shapes and avoid full array push dispatch on proven receivers. The [first report](01-why-react-ssr-costs-more-than-node-and-how-to-improve-it.md) shows V8's indexed field loads and inline stores. Those changes affect allocation, invalidation and dispatch together. Neither the timing ratio nor this profile tells us their separate speedups.

## How to extend trace-repl

Start with CTK native x86-64 builds carrying their exact binary, function names, bytecode site keys and final code ranges. Support flat user-cycle samples and Callgrind instruction records as separate metrics. Add stack navigation only where genuine call chains or measured call edges exist. This is a proposal. The local HTML view demonstrates the grouping with the evidence available today.

1. **Emit ranges from the same build.** `apps/js/src/stages.ts:125–131,217–237` already maps origins to function keys plus bytecode offsets. It picks the first reachable location. Preserve the inlining chain and ambiguous origins alongside that choice. At `apps/js/src/engines.ts:69–74`, follow optimized IR into compileNative. Carry origin IDs through selection and register allocation. Resolve labels after assembly and linking. Record module build ID, half-open relative PC range, function version, site, operation and classification such as guard, spill, call or fallback. Leave unattributed instructions visible. A symbol table alone cannot distinguish the two calls above.
2. **Import cost once.** Normalize sampled addresses with the recorded module mappings and file offsets. Join only to the matching build. Keep sample period, unit, workload and run distinct. Charge each leaf once. A sample inside a shared runtime helper belongs to that helper until a trustworthy caller is available. Never split its cycles using instruction ratios from a different run.
3. **Pivot the same records.** Let an execution view group by recorded stack, source and bytecode. Let a compiler view group by the selected lowering and generated operation, then caller and site. Show the actual decision beside the V8 feedback and TurboFan nodes using the existing site key in `apps/js/docs/trace-repl.md` §1. If multiple passes contributed, keep secondary origins as links. Charging each pass the full cost would duplicate work.
4. **Separate opportunities from savings.** A missed specialization has no executed instructions of its own. Label it as a hypothesis attached to the observed fallback. For a measured change, join matched builds by stable site and compare total work, calls and work per call. Retain regressions and unmatched rows. Changing one pass can also change later inlining and register pressure. A difference belongs to that intervention as a whole.

~~~text
measured leaf → matching binary + relative PC → emitted operation → source site
      │                                            │                 │
      └─ actual caller chain if recorded           └─ decision       └─ V8 graph
paired experiment → delta by stable site + unassigned remainder
~~~

A useful first acceptance case is the pair of calls above. Require two distinct sites, correct call counts, one charge per leaf and the same total after regrouping. The equality experiment should show a zero delta in outer calls and a negative delta in descendant instructions. A flat-only profile must leave the helper caller unresolved. This would be enough to decide whether to expand coverage before adding a general pass history.

## Reproduction

Use the worktree root and the pinned inputs described in report 01. The six-render baseline is script 04's original terminal experiment. Recreate that particular baseline on d636987 if needed. The current compiler already has the filter. The capture uses the production source at 200f4d0 plus the stage selection in fe732df.

~~~sh
A=$(realpath ttmp/2026/12/12/CTK-JS-027--*/scripts)
batch bash "$A/01-trace.sh" getChildFormatContext
# In a second shell with A set, then stop the server with Ctrl-C
bash "$A/02-query.sh" getChildFormatContext
batch bash "$A/12-equality.sh"
batch bash "$A/13-sample.sh"
batch bash "$A/14-addresses.sh"
batch bash "$A/15-perf.sh"
python3 "$A/16-hotspots.py"
objdump -d -Mintel --start-address=0x1310c0 --stop-address=0x131260 "$A/work/react-ssr6.so"
~~~

Use fresh capture and experiment directories. Script 13 builds the 200-render native binary. Its gprofng timer capture was unreliable and is excluded. Script 15 uses perf in user mode on that binary. Script 16's example addresses are specific to the original six-render build. Resolve the direct body and calls again for another binary. The [diary](../log/01-diary.md) records the failed captures and access constraints.
