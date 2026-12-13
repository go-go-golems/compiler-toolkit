---
Title: Gate core and evidence — intern design and implementation guide
Ticket: CTK-GATE-CORE-001
Status: active
Topics:
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/gate/cache.ts
      Note: Capture and materialize a Git tree
    - Path: repo://tools/gate/src/deploy.ts
      Note: Publish to a host atomically
    - Path: repo://tools/gate/src/evidence.ts
      Note: Assemble submitted evidence
    - Path: repo://tools/gate/src/policy.ts
      Note: Work identity and host eligibility
ExternalSources: []
Summary: Capture one Git tree, preserve input identity, separate work policy and assemble accepted evidence.
LastUpdated: 2026-12-13T17:37:50.020011156-05:00
WhatFor: Implementation and review in tools/gate.
WhenToUse: Start here before changing selection, submission, reuse or the host executor.
---

# Gate core — from a Git tree to a justified result

CTK-GATE-CORE-001 · Engineering guide for a first contribution

## 1. Start with a concrete question

You are moving a native runner from the WebAssembly compiler into a shared workspace. Both the compiler you edited and other compilers consume the runner. Which tests must pass, which tree did the machines receive and which earlier results can be trusted? The answers depend on each other. A fast scheduler cannot recover an omitted test or detect that a client sent bytes from a different revision.

This ticket establishes three boundaries. A Git snapshot identifies the work. The plan names the obligations. Results are assembled into records for the existing evaluator. CTK-GATE-FEEDBACK-001 consumes those records to improve live feedback and history. Keep the two changes independently reviewable.

The baseline is commit `16fc40f` on branch `ctk-gate/core`. All paths are relative to the repository root. Read `tools/gate/README.md` and chapters 1 and 8 of `tools/gate/docs/user-guide.md`. You can understand the mechanics without access to the machines.

### Supported inputs and limits

The remote path operates on this repository's ordinary Git worktrees with tracked and unignored untracked files, executable modes, regular files and symlinks. The deployment uses Linux, Git, SSH and rsync. The checked repository uses no submodules or content-changing checkout filters. Worktree policy includes the loaded configuration, including ignored ticket links. Keep configuration and workspace manifests stable while the client loads and plans. The digest of those overrides travels separately from the Git tree. The gate already supports explicit changed paths, planning another commit and planning from a non-Git copy with explicit changes. Preserve these uses.

`--here` is the in-process mode for the local architecture. Its executor deliberately maps the tree to the local checkout, where workflows depend on local data and outputs. It has no durable cross-request proof store. Keep that contract explicit. Remote publication is the boundary at which executing a later edit under an earlier name can contaminate reusable evidence.

## 2. Learn the nouns before changing the code

A workspace is an npm package. Some contain language front ends, others implement shared intermediate representations, optimization passes and machine backends. A suite is a configured way to verify a property of those packages. Its runner writes records keyed by whatever it counts. A package test might count tests under checks-on and checks-off. An item could represent an entire test file with many assertions.

An event gives the reason for running checks. The table in `.gate.d/90-events.ts` decides which suites are taken when a workspace owns a change, when it is reached through dependencies and when it lies outside the change. The planner expands each selected family into demands on architectures. A request groups demands. A command may submit several requests. A job is a scheduled attempt to cover items. Several requests may share a job, and a single demand can need several jobs.

```text
change paths     event policy      suite catalogue
     |                |                   |
     +----------------+-------------------+
                      |
                    plan
                      |
          request A   |    request B
              |       |         |
           demand 1   |      demand 2
              |       |         |
         +----+-------+---------+
         |            |         |
   earlier proof   shared job   new job
         |            |         |
         +------------+---------+
                      |
             per-demand records
                      |
              suite expectations
```

The scheduler answers when and where to run work. Evaluation answers which claims the results support. Placing both decisions in one scheduler class would force the simulator to understand every suite and make results depend on whatever configuration the machine currently has.

### Code-reading route

- `tools/gate/load.ts` and `config.ts` read numbered scripts. `.gate.d/10-suites-packages.ts` shows concrete workspace expectations. `.gate.d/01-hosts.ts` describes uu and bling.
- `tools/gate/select.ts` computes changed paths and workspace reach. `roots.ts` handles root manifests, lock files and ignore rules. `src/catalogue.ts` resolves a suite into the inputs and execution description a demand carries.
- `tools/gate/src/plan.ts` exposes `planTree(o)` for a checkout and `plan(o)` for policy over explicit inputs. `src/cli.ts` fills arguments such as timing labels and submits the requests.
- `tools/gate/cache.ts` builds a tree using a temporary Git index. `src/inputs.ts` and `inputs.ts` turn resolved paths, harness code, data pins and tools into a digest. `src/deploy.ts` publishes the tree.
- `tools/gate/src/scheduler.ts` owns the state machine. `src/remote.ts` connects it to `src/hostd.ts`. `job.ts` and `enforce.ts` execute and check reads.
- `tools/gate/records.ts` defines the runner data. `verdict.ts` handles counts and expectations. `src/verdict.ts` evaluates assembled demands. The distinction between a runner record and an entire demand matters when a suite is split across jobs.

## 3. What is wrong with the original boundaries?

### Renames hide obligations

At `4bb1148` Git identified `apps/wasm/src/native/host.c` moving to `packages/run/src/native/host.c`. Asking for names alone with rename detection returned just the destination. During the earlier investigation two isolated dry plans with the then-loaded ticket configuration produced 23 and 25 demands. Adding the source restored both architectures of `test/apps/wasm`. The counts are observations about that checkout, not a new required count.

The simplest correction is to ask Git to show deletion and addition. A parser for rename similarity and old/new fields would solve a larger problem than reachability needs. Use a single path-difference function for worktree, revision and inert-only comparisons. Keep NUL separators so whitespace and embedded newlines do not split names.

### A live checkout is not a published snapshot

The old client called `treeInfo`, planned via a second reading of the worktree, then enumerated live files again for rsync. Imagine a file saved during the SSH handshake. A job might be labelled A, fingerprinted B and run C. A marker saying that rsync finished does not establish which tree it copied.

```text
before    hash(A) ---- plan(B) ---- rsync(C)

after     captured Git tree
             |       |       |
            diff   digest   checkout in temporary directory
                                 |
                           publish to hosts
```

Use the full Git object ID for local lookup. Retain the deployment's tree naming convention where needed for the client and host protocol. Resolve the comparison base against the committed revision, and diff the merge base against the captured tree. A tree object has no parents, so asking Git for its merge base directly is wrong. Preserve ignore reach for worktrees. Configuration is a loaded policy input and has its own stamp.

### Equality for reuse

The scheduler used a fallback keyed by tree when the digest ended in `?`. Missing data or a missing toolchain version makes cross-tree reuse unsafe. Throwing away the known digest also makes different ignored ticket overrides collide on one tree. Compose the key from family, variant, architecture, parameters and known input identity. Add tree scope when the policy or incompleteness requires it.

| Same family and item | Reuse eligible? |
|---|---|
| Complete equal inputs across trees under reuse policy | Yes |
| Incomplete equal inputs across trees | No |
| Same tree with different known parts | No |
| Same tree, equal partial digest and parameters | Yes, subject to ordinary proof checks |

Eligibility is only the first step. Expiry, audit selection, enforcement and flaky-item handling still matter. Queue attachment and completed proof lookup must use the same equality relation. A separate “fast” equality check for one of those paths would undermine that invariant.

## 4. Implementation sequence

### Step A — capture once and publish safely

Use the existing Git index logic. It already accounts for the real index timestamp so same-size edits in the same tick are not missed. Preserve it. Extend the plan entry point with an explicit snapshot from submission. For independent previews the planner can capture one itself. Preserve command-line `--changed` as an explicit change selection.

```text
snapshot = treeInfo(repo)
base = mergeBase(baseRevision, committedHead)
paths = explicitChanges or diff(base, snapshot.hash)
inputs = fingerprinter(catalogue, snapshot.hash, tools)
plan = planEvent(paths, inputs, event)
for host needing this tree:
    copy the materialized snapshot to staging
    mark the completed staging directory
    publish it as one directory on that filesystem
submit only after publication succeeds
```

A temporary index can be populated with `git read-tree` and exported via `git checkout-index --all --prefix=.../`. An isolated probe in this worktree matched the captured `cache.ts`. Do not write to the user's index. Keep the local directory alive until every concurrent transfer has finished. On the host stage under the same parent and publish by rename. Handle concurrent publishers of the same tree by accepting a completed winner. Limit cleanup to the private staging directory. Do not delete the shared tree.

The cheaper alternative is to hash the live checkout after rsync. A file could change and change back during the transfer, and two hosts could still receive different contents. Materializing one source costs local I/O and temporary disk. It buys a well-defined input for the existing upload mechanism.

### Step B — give each decision one home

Keep plan selection in the planner. A campaign declaration may describe work with no executable runner yet, as Csmith does in `.gate.d/50-campaigns.ts`. Treat such work explicitly as planning information. Do not let a CLI filter silently remove a required obligation. The operator must be able to tell that a preview is not an executable campaign. A selected local architecture is a declared projection, not proof of the other host.

Move pure work-key policy out of the state machine. The scheduler still owns maps, job transitions, audit sampling and decisions that depend on changing state. Both real and simulated runs call the same policy function. Avoid a plugin per scheduling decision. Start with the functions that have independent inputs and independently testable answers.

### Step C — separate evidence assembly from host transport

A record assembly function needs the settled item-to-job associations, accepted lines and job ends. It should not know about SSH, SQLite or command arguments. Have the existing Remote driver supply those lookups. Preserve the job that supplied each item even when it belonged to another request. Preserve unreported counts, deferred work, submitted suites, stop reasons and per-host log locations.

```text
for demand in request:
    for item, result in demand.results:
        locate the job that supplied the result
        retain each contributing job once
        take that item's line if it exists
    emit records with the original expected item count
```

An absent line must not reduce the expected count. The evaluator needs that gap to report missing work. Put record types with the facts they represent. Keep `judgeDemand` and `judgeRequest` as the evaluation API, and keep `judge` responsible for runner-specific counts. A second verifier in the DB writer would drift.

## 5. How to review and validate

Review one commit at a time. A file move alone cannot demonstrate a cleaner boundary. Look for a removed decision from the CLI or remote driver, a function with explicit inputs, and a test that uses it without the cluster.

| Property | Cheapest useful check |
|---|---|
| Tree survives subsequent edits and deletions | temporary Git repository in cache tests |
| Both rename endpoints reach planning | real rename fixture, both endpoint names |
| Partial digest affects reuse | deterministic scheduler driver with two inputs |
| Records retain contributing jobs | existing remote fixtures for shared and cached work |
| Selection and campaign semantics | planner cases and recorded plans |
| Full lifecycle | workspace gate tests and checkpoint |

Use the existing `test/tools/gate` and `typecheck/tools/gate` suites. They already cover the package, including deterministic simulations and a toy repository. Exercise a negative case by applying the regression tests to the old decision before replacing it. Run requests through the repository gate using `--base 16fc40f`. The server may be an older deployment. A remote job runs the branch's test sources, while `--here` exercises this checkout's actual scheduler. Never restart the shared service as part of this change.

### Maintenance rules

The project remains a single workspace package. No adapter for the old internal API is needed. Update call sites and tests in the same change. Keep job-harness import closure tests in mind when moving files. Leave the scheduler's state transitions deterministic and its clock supplied by the caller. Keep operational policy in the repository scripts.

### Later

- General submodule and custom checkout filter support require a defined packaging contract beyond this repository's Git layout.
- A separate build artifact store needs a second real consumer and an explicit retention policy.
- Broader scheduler decomposition should follow measured admission or forecasting problems. Splitting mutable state by file alone would obscure ownership.
