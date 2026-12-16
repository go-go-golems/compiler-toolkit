---
Title: Preserving the identity of executable ticket inputs in Gate
Ticket: CTK-CL-RET7
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/gate/cache.ts
      Note: Git tree records
    - Path: repo://tools/gate/inputs.ts
      Note: Resolved inputs, inclusion, execution copy and fingerprint
    - Path: repo://tools/gate/select.ts
      Note: Reachability and workspace ownership
    - Path: repo://tools/gate/src/cli.ts
      Note: Attribution of nearby verdicts
    - Path: repo://tools/gate/src/inputs.ts
      Note: Client fingerprint assembly
    - Path: repo://tools/gate/test/toy.test.ts
      Note: End-to-end request reuse and nearby status
ExternalSources: []
Summary: Trace declared test inputs from the Git tree through execution and evidence reuse.
LastUpdated: 2026-12-16T03:40:34.7121958-05:00
WhatFor: Prevent a changed ticket script from inheriting a result for the previous program.
WhenToUse: Review a Gate path rule or investigate stale compiler evidence.
---

# Preserving the identity of executable ticket inputs in Gate


## 1. The guarantee the compiler project needs

Take a compiler checkout, change only the program used to compare it with a reference implementation, and submit the same test suite. The second job must run that program or reuse evidence obtained with the same program. The scheduler has to make this decision before execution. It cannot infer how the program changed from a checksum printed after the run.

This review began with a Common Lisp test driver. In CTK-CL-021 the first SBCL command used `--script probe.lisp`. The revised command selected non-interactive evaluation and called `(load "probe.lisp")`. The new invocation was intended to expose the normal compilation warning behaviour in a fresh process. The new request reported the first invocation's failure. Both runs named job `j9285`. A comparison of the exact Git trees found different driver blobs and identical suite definitions.

The result is relevant to all compiler clients. Ticket directories contain design documents and archived data, and they also contain executable test drivers and input programs. A priority of the current architecture is to put an experimental compiler through the same scheduling and correctness checks as an established one. That objective fails if a changed driver can inherit the verdict from an earlier copy.

### Supported input domain

This work covers Git checkouts planned with the repository's Gate client. The ordinary input is a valid configuration, an event, a base and a snapshot. Configuration scripts can be permanent entries or worktree-specific links. The existing system supplies these components.

- Directory defaults are repository-relative prefixes ending in a slash, registered by `g.inert(paths)`. This checkout registers `ttmp/` in [02-data.ts](../../../../../../.gate.d/02-data.ts).
- A suite selects workspace inputs and additional paths through the existing [input declarations](../../../../../../tools/gate/types.ts). An ordered pattern list can include literal paths, directories, `*` and `**` patterns and exclusions beginning with `!`. The last matching pattern decides. No new pattern language is required.
- The same resolution is used for suite, campaign and timing families for which the catalogue constructs `Resolved` inputs. This ticket covers the paths a family declares. It assumes the declaration reflects what the job reads. Existing enforcement remains necessary.
- A test can run in a copy of the declared inputs, or it can be an existing unenforced job whose ordinary scope is the entire non-inert tree. Both need a way to include a declared input under an otherwise inert prefix.
- A fingerprint with a complete toolchain and data pins can be compared across different trees. An unknown component keeps Gate's existing restriction on reuse. No new fallback to another host, tool version or data set is introduced.

The target property is a property of a pair of snapshots. With configuration, harness, tools, data and host selection held fixed, a changed declared file must affect the suite fingerprint. An unrelated ticket note that no declaration matches must leave it alone. Deletion and rename are important. A caller can delete a script and leave only the reference to the old path. Reusing a passing result then hides the missing dependency.

## 2. Understand the path from a checkout to a verdict

A Git commit identifies the last recorded source version. A Gate tree identifies a snapshot of the actual worktree including uncommitted files that Git accepts. A suite fingerprint identifies the subset of the tree and the non-file inputs that one operation uses. A job identifies an execution. A verdict identifies the assessment of observations under a set of expectations. These five identities answer different questions.

Start by following a single invocation.

```text
.gate.d scripts and a ticket link
          │
          ▼
  Builder.api and loadConfig ──► catalogue of families
                                      │
                           resolve(suite, workspaces)
                                      │
                         ordered inputs and options
                          /            │           \
                         /             │            \
              changed paths        Git tree IDs      checkout paths
                   │                  │                   │
          reachOf + event         fingerprinter        filesOf
                   │                  │                   │
              requests ─────► scheduler lookup        job copy
                                      │                   │
                           previous / running / new ◄─────┘
                                      │
                               item ledger
                                      │
                                judgeRequest
```

The left branch answers whether the event asks for a suite. An explicit `--also` or a local configuration can select a suite even when no tracked application source changed. The middle branch asks whether two demands may use the same evidence. It must be correct even if the caller requested the suite by name. The right branch supplies the bytes to a new job. A file can appear in the copy and still be absent from the key. That particular mismatch is the defect under review.

### File and API map

All project paths in this guide are relative to the repository root. The types belong to Gate. The fix requires no public compiler API.

| Source | Entry point | Question for review |
| --- | --- | --- |
| [load.ts](../../../../../../tools/gate/load.ts) | `listConfig`, `loadConfig`, `link` | What content does a local configuration hash identify? |
| [config.ts](../../../../../../tools/gate/config.ts) | `Builder.api()`, `g.suite`, `g.inert` | Where are the defaults and explicit declarations registered? |
| [src/catalogue.ts](../../../../../../tools/gate/src/catalogue.ts) | `Catalogue`, `catalogueOf` | Which families receive resolved input patterns? |
| [inputs.ts](../../../../../../tools/gate/inputs.ts) | `resolve`, `matcher`, `reads`, `filesOf`, `fingerprint` | Which files enter the copy and which file records enter the digest? |
| [cache.ts](../../../../../../tools/gate/cache.ts) | `treeInfo`, `treeIndex` | How does Git represent an edit, addition, executable-bit change or removal? |
| [select.ts](../../../../../../tools/gate/select.ts) | `affected`, `reachOf` | Which changes can be matched by a family, and which workspace owns the change? |
| [src/plan.ts](../../../../../../tools/gate/src/plan.ts) | `changeOf`, `planTree` | How do policy, reach and fingerprinting combine, including the parts of an integration request? |
| [src/inputs.ts](../../../../../../tools/gate/src/inputs.ts) | `fingerprinter` | Where is the index constructed for a submitted tree? |
| [src/cli.ts](../../../../../../tools/gate/src/cli.ts) | `headStatus`, `inertOnly` | Can an old verdict be attributed to a worktree whose script changed? |
| [src/scheduler.ts](../../../../../../tools/gate/src/scheduler.ts) | `Scheduler` and its ledger | Which job produced a result? |

### Assemble a small caller

A configuration linked with `gate link` is evaluated by the client. Describing the suite does not run its driver. The following excerpt uses the same declarations as the [controlled experiment](../gate/50-proof.ts). This is the public API an author needs. Names in this example are illustrative.

```ts
import type { GateConfig } from '@go-go-golems/ctk-gate'
import { ALL, at, NODE } from '#gate/lib.ts'

export default (g: GateConfig) => {
  const script = 'ttmp/A/scripts/check.mjs'
  const name = 'cl/declared'
  g.suite({
    name, what: 'Check the compiler result',
    cwd: '.', argv: [...NODE, script], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/common-lisp'],
    inputs: { paths: [script], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  })
  g.join('test', {
    suites: [name], when: 'reached',
    strength: 'required', why: 'Check the compiler result',
  })
}
```

The sample uses one process and one required exit observation because there is one command to check. The local probe completed in approximately a second. The minute estimate is the minimum whole minute used for short probes in this project. The timeout follows the existing small-probe configuration. Neither value controls the evidence decision.

An extension can broaden this input set using `g.suite.replace` without changing the compiler. Inspection can take place without launching the command.

```ts
g.suite.replace('cl/declared', s => ({
  ...s,
  inputs: {
    ...s.inputs,
    paths: ['ttmp/A/scripts/**',
            '!ttmp/A/scripts/rejected.*',
            'ttmp/A/data.json'],
  },
}))

const s = g.suite.get('cl/declared')!
const r = resolve(s, workspaces, { inert: ['ttmp/'] })
reads(r, 'ttmp/A/data.json')            // true
reads(r, 'ttmp/A/scripts/rejected.ts')  // false
```

`resolve` and `reads` are internal diagnostics imported from `tools/gate/inputs.ts`. They take an existing workspace list. A repository author can inspect the actual plan with `npm run gate -- plan test --base REV`. The job still needs to be submitted to observe an outcome.

## 3. Reproduce the defect with independent evidence

### A controlled experiment

[00-probe.mjs](../scripts/00-probe.mjs) creates an isolated Git repository with six tracked files. It changes one file at a time from `1` followed by a newline to `2` followed by a newline, computes a new worktree tree and restores the file before the next case. The use of equal lengths removes file size as a deciding factor. The script checks that the tree ID changed and that the final ID equals the initial one.

The three positions of each bit string denote the first declared suite, a second suite with its own input and an unenforced control, in that order. A one in the first column of observations means the existing input predicate includes the path. The next columns record which suites the raw change reaches and which fingerprints actually change. The numbers below come from [Gate tree 04775fddda96fbc3](../sources/00-probe.txt).

| Changed path | Included | Reached | New key |
| --- | --- | --- | --- |
| `ttmp/A/scripts/check.mjs` | 100 | 000 | 000 |
| `ttmp/A/data.json` | 100 | 000 | 000 |
| `ttmp/A/scripts/rejected.ts` | 000 | 000 | 000 |
| `ttmp/A/notes.md` | 000 | 000 | 000 |
| `ttmp/B/control.mjs` | 010 | 000 | 000 |
| `README.md` | 001 | 001 | 001 |

The three bad rows include both a literal file and a directory pattern. The negative pattern works. The unenforced control shows that a non-inert edit still affects the broad reader. The experiment holds the local configuration hash constant because that is the condition under which a linked script can change independently of its configuration.

### Observations from the Lisp worktrees

Gate exposes `wait ID … --json FILE`. Every item has a family, an architecture and, once supplied, a job ID. The `via` field distinguishes an actual execution, an already available result and ongoing shared work. [01-project.py](../scripts/01-project.py) reads those reports and asks Git which ticket paths differ between the submitting trees. [01-lineage.mjs](../scripts/01-lineage.mjs) registers the actual historical suite definitions, resolves their ordered globs and tests the intervening paths against each consumer.

```text
for each reused item in the target request:
    locate the actual run with the same job, family and architecture
    take the changed ticket paths between source and target trees
    compute the target family's input set with Gate's own resolver
    report each changed path in that set
```

A mismatch establishes that an item is stale with respect to its **declared** inputs. It cannot show that the compiler would return a different answer. A helper can be imported yet contribute only to a code path that this particular test did not exercise. It would be unsafe to base evidence reuse on that possibility.

| Request | Items | Reused | Reused with changed declared paths |
| --- | ---: | ---: | ---: |
| r8598, initial CL-017 | 155 | 0 | 0 |
| r8755, amended CL-017 | 155 | 152 | 23 |
| r8856, CL-018 candidate | 155 | 20 | 0 |
| r9282, original diagnostics | 3 | 0 | 0 |
| r9286, revised diagnostics | 3 | 3 | 3 |

These counts are [reproducible](../sources/01-lineage.txt) from the [projected requests and file deltas](../sources/01-jobs.json). The new octet-vector branch of the CL-011 oracle affected more declarations than the failing sequence case. The updated CL-017 request ran the three previous failures, yet reused 23 other successful items whose declarations also included changed content. CL-018 reused only 20 prior results. Each had a matching ticket input set according to this check.

This audit is limited to the recorded requests, their intervening ticket paths and the stated configuration. It makes no claim about unrelated histories. The complete CL-017 set was resubmitted under an independent configuration as r9302. The corrected diagnostic baseline was independently requested as r9287.


## 4. Design one input decision

### Retain a complete Git index

The Git tree already contains the path, mode, object kind and object ID that the client needs. `treeIndex` should parse those records without applying configuration policy. `fingerprinter` should give the collection to the existing per-family fingerprint operation. The operation can then evaluate the same membership rule as the executor.

The simplest alternative would be to remove `g.inert(['ttmp/'])` from this repository. That would include every unrelated diary and archived log for broad unenforced readers. It would also leave the defect in any other repository that uses the API. A second alternative is to embed a manually computed digest in each ticket's command. The diagnostic study used this to obtain independent evidence during the incident. That solution duplicates glob selection in the test configuration and is particularly vulnerable to omissions in shared helpers. The existing per-family resolver already knows most of what is required.

A full snapshot contains thousands of ticket files. Keep the correctness rule simple and avoid sorting every irrelevant path again for each family. Match first, sort the selected path records in the existing deterministic order, and hash them. The harness has its own ordering and identity. Keep it distinct from the suite's declarations. A declared harness file can intentionally occur in both sections.

### Resolve one predicate

For an enforced suite, the existing positive and negative glob semantics are authoritative. For a broad unenforced suite, the ordinary tree remains in scope. Inside an inert prefix, fall back to the explicit declarations. A compiled matcher bound to one resolved input list can be reused across the paths of a directory. Rebuilding a joined list of patterns for every file causes unnecessary work in this inner loop.

```text
reader = compile the existing ordered patterns
includes(path):
    if unenforced and path outside inert prefixes:
        return true
    if path is the workspace membership pseudo-path:
        use the existing npm rule
    return reader(path)

identity(family, snapshot):
    add the digest format label
    add sorted file records for included paths
    add definition, harness records, local configuration and host facts
    add workspace membership, external pins and tool versions
    return the existing comparable or tree-specific representation
```

The actual npm copy can contain additional manifests needed to build the workspace layout. Gate already treats the workspace membership and package dependency changes specially. Do not hash all manifest contents simply because these files are present for installation. Preserve `filesOf`, root handling and the synthetic `npm:workspaces` rules.

A tempting alternative is to add another matcher solely for ticket files. That makes the execution copy and the evidence digest depend on two path languages. This implementation should instead continue to expose the ordinary `reads(input, path)` operation and use the same underlying predicate for bulk operations.

### Preserve affected paths without creating workspace changes

Keep the names of paths under an inert prefix in the candidate set examined by `reachOf`. Avoid assigning them to a workspace or treating an ignored ticket-only `.gitignore` as an unconditional change to every job. An unselected note will fail every applicable membership test. A declared driver changes a specific family without implying a code change in the compiler itself.

```text
for each changed file:
    if file has a default-inert prefix:
        retain the path for ordinary membership testing
        skip root and workspace classification for this file
    else:
        apply the existing root and workspace classification

for each family:
    selected_by_change = any changed path read by this family
    apply event rows, local configuration, explicit requests and filters
```

The simplest alternative is to keep the original change filter because a local suite is already selected. That does not address an explicitly declared input in an ordinary configuration or a caller asking which change reaches which reader. It also leaves the planning API inconsistent with the execution copy.

### Keep status conservative

`status --head` allows the same worktree to reuse the display of a prior verdict when only inert directories differ. A directory-prefix check is insufficient after explicit inclusion. Keep the existing Git comparison, same-worktree and configuration tests. In addition, require every changed path to be outside the declared readers in the current catalogue before presenting another tree as equivalent.

The simpler extreme would be to require exact Git tree equality. That would cause an unrelated diary entry to remove the displayed proof even when the configuration explicitly excludes it from every job. A more precise alternative would replay the exact old request policy over the two snapshots. It costs more, needs detail about old configurations and is unnecessary to prevent an incorrect positive. Checking all current families can withhold an otherwise applicable neighbouring verdict. The exact-tree result remains available.

### Retire incomplete keys

Advance the fingerprint format label. A deleted script is the important edge case. The old implementation hashed no bytes for a ticket script even when it existed. If the file is later removed, the new matcher also sees no bytes. With the old format label these two records could collide whenever the surrounding harness has not independently changed. Incrementing the digest label invalidates the old equivalence, including for clients using Gate outside the repository under test.

Key changes can produce a temporary increase in scheduled work. This is a one-time consequence of no longer using the earlier equivalence relation. The scheduler already accepts an opaque key and compares it for equality. No database migration, manual deletion of evidence or interruption of live jobs is required. Jobs that were submitted by old clients keep their original identity. The active tests of the Lisp candidate should retain their original receipts. A future combined qualification must use the corrected client.

## 5. Implementation and review procedure

Start with the measured reproduction. Change the existing input operations and their clients together. Use a focused suite to obtain quick feedback, then run the Gate workspace tests and the checkpoint through the same scheduler used for the rest of the compiler. Do not launch the test runner directly.

1. Read the existing [enforcement tests](../../../../../../tools/gate/test/enforce.test.ts), [Git snapshot tests](../../../../../../tools/gate/test/cache.test.ts), [planner tests](../../../../../../tools/gate/test/plan.test.ts) and [end-to-end tests](../../../../../../tools/gate/test/toy.test.ts). Locate the cases for changes to local configuration separately from changes to a referenced script.
2. Add a permanent regression in the workspace. Use the real index on temporary Git trees, and an ordinary suite whose setup stays unchanged. Include a second suite that does not read the file. Check changes, addition, deletion, name changes, negations and an explicit inclusion in an unenforced reader.
3. Change the index and change selection. Keep the catalogue input matcher as the authority. Check `status --head` using a linked suite with a separate driver. A note edit must still permit a neighbouring verdict. An input change must rule it out.
4. Check the repository-wide configuration rules. The check for application source referring to a ticket path remains in force. A suite declaring a driver has a different role from a production package importing it.
5. Turn the original experiment's `--check` mode on. Check every bit position in all six rows. Run the frozen lineage projection again. It describes the old observations and should still find the old mismatches.
6. Submit a pair of remote requests with the same configuration and different contents in the test driver. Observe run, shared and cached item counts and fresh output from the changed job. Include an unrelated edit as the positive reuse control. Keep both clients on the same corrected Gate revision and the same test toolchain.
7. Publish the corrected evidence, the independent Lisp replays and the limits of the audit. The historical commands and failure rows remain useful evidence even when the corrected tests pass.

### Reproduction commands

Run these from the repository root in a worktree containing this ticket. A local probe uses the same Gate planner and job enforcement as a remote request. It does not create remote evidence. The snapshot ID in a later worktree can differ from the recorded one.

```sh
t=ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs
npm run -s gate -- link "$t/gate/50-proof.ts"
npm run -s gate -- test --here --base 8df03f6 \
  --also cl/proof-identity --suites cl/proof-identity
npm run -s gate -- unlink 50-proof.local.ts

npm run -s gate -- link "$t/gate/51-lineage.ts"
npm run -s gate -- test --here --base 8df03f6 \
  --also cl/proof-lineage --suites cl/proof-lineage
npm run -s gate -- unlink 51-lineage.local.ts
```

For the original evidence projection the request JSON was obtained from the existing server. The projection requires that the submitting repository still has the temporary Git trees. The standalone lineage check operates on the saved projection. See the [implementation diary](../log/01-implementation-diary.md) for original paths, failures and commands.

### Acceptance table

| Observation | Required outcome and reason |
| --- | --- |
| Script and data edit | Both selected by the declaring suite, with changed keys |
| Excluded file and note | Neither selected nor able to invalidate an unrelated proof |
| Other declared script | Changes only its reader's identity |
| Non-inert broad control | Existing broad selection still applies |
| Deleted script | Earlier successful result cannot satisfy the new request |
| Changed script under the same link | No attribution of a neighbouring pass because of the prefix |
| Fresh execution and stable repeat | The second script is observed, and identical inputs can still share evidence |
| Two architectures | Results tested using each host's actual toolchain and its independent key |

The test set follows from the independent branches of the input decision. It is not a statistical sample of all possible path names. Test speed is diagnostic. The acceptance criteria are input selection, observed results and accurate accounting of evidence.

## 6. Verified result and deployment advice

Commit `e9d46aa` implements the design. Both the local and remote checks included the Gate type check. The remote [checkpoint](../sources/clret7-checkpoint.txt) passed all 30 items on uu. Its Node runner reported 287 passing tests and five skips. The host cannot run a second tracer inside this enforced job, and the temporary checkout does not supply every Git history fixture. The next experiment exercised the actual enforced copy on both target architectures.

In the [controlled repository](../sources/02-fixed.txt), every row now has the same three vectors. Changing the included script or data file changes only the first family. Editing the second ticket's control selects only that control. Neither the excluded file nor the note affects either family. The README remains an ordinary non-ticket input. Previously three of these six rows disagreed. The production tests include deletions, broad inputs and the separate status decision.

### Verify actual execution independently of a green check

The [two-host study](../scripts/02-edit.sh) used one suite, one configuration (`645b7f6f871930d7`), three Git snapshots and the same two hosts throughout. The driver printed a literal. It used one valid value in the initial request and a different equal-length value after the edit. This makes a stale cache entry directly visible even if every job exits successfully.

| Change | Request and tree | x64 | ARM64 | Printed value |
| --- | --- | --- | --- | --- |
| Original driver | r9511, bdab3c811714929a | Ran j9512 | Ran j9513 | first |
| Driver changed | r9519, 1d00dbac4ac476b0 | Ran j9520 | Ran j9521 | other |
| Unrelated note and reports | r9522, 90c9da91219c7826 | Reused j9520 | Reused j9521 | other |

The [audit script](../scripts/03-edits.py) joins each architecture's ledger entry with the job directory and literal in the execution log. Compare its [six rows](../sources/03-edits.txt) with the [initial](../sources/02-first.json), [changed](../sources/02-changed.json) and [unchanged-input](../sources/02-repeat.json) requests. Re-run the audit with `python3 scripts/03-edits.py` from the ticket. It needs only the saved evidence. To repeat the experiment on new requests, use a separate worktree and run `bash "$t/scripts/02-edit.sh"` from the repository root with `t` as in section 5. The script writes its own driver and observations. A repeat with the same configuration may already have proof of both exact inputs. Inspect job identities and values before interpreting fresh-run expectations in the historical audit.

### Use the corrected client for release evidence

A rerun of the [lineage reconstruction](../sources/03-lineage.txt) after the repair reached the same historical conclusions. Retiring a key does not change an older ledger. Use CL-017 request `r9302` for the replay. All 155 items executed. Use the CL-021 diagnostic comparison rerun and checkpoint `r9476` which passed 372 items. For CL-018, no changed declared ticket input was found among the 20 prior jobs in `r8856`. This is limited to the examined snapshots and configuration.

The submitting client constructs the fingerprint, so the two-host study required no service restart. Bring the client change into each worktree used for future submissions. Old clients continue to use their previous algorithm. Expect an initial miss for unchanged work under the new version. A repository administrator need not empty all existing results. Compare old proofs with their actual inputs when they matter to a release.

### Later

- **Transitive imports of configuration helpers.** The client hashes linked configuration text and the resolved family definition. General dependency tracking for imported build-time modules needs a separate loader design.
- **Historical audits beyond these requests.** They depend on access to retained trees and appropriate suite definitions. Do not infer an error in other releases without that comparison.
- **Precise per-request neighbouring status.** The conservative catalogue check is adequate for this correction. Precision can be revisited if valid nearby results disappear often.
- **Timed planner optimization.** Measure a representative repository and the new matcher under Gate's timing protocol before considering a separate index or an incremental cache.
