---
Title: Implementation diary
Ticket: CTK-CL-ROADMAP
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Engineering an interactive Common Lisp implementation"
LastUpdated: 2026-12-14T23:20:23.880774714-05:00
WhatFor: "Engineering an interactive Common Lisp implementation"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-ROADMAP.

## Step 1 — Select work from the measured baseline

I checked the baseline and started a separate branch. The existing application has an executable closed-program path. A live compiler needs persistent identity and a runtime that survives individual calls.

### Prompt Context

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Interpretation.** Build the implementation in stages, publish each completed technical result and keep the roadmap revisable. The intended outcome is an industrial Common Lisp system and demonstrably useful shared compiler mechanisms.

### What I did

- `git switch -c ctk/common-lisp-world` at `6c90fb0`. Existing unrelated untracked files remain outside the work.
- Created the parent, CTK-CL-007 through 011, RET1 and RET2 with docmgr. Divided the design by data ownership.
- Recounted the CTK-CL-006 inventory using `python3 ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/01-priorities.py`.

### Why

The most useful next test retains a real closure across a definition change and collection. The existing arena resets before this can be observed.

### What worked

21,829 registered names, 408 original matches and 27 helper-assisted. The exact intersection of reader involvement and SIGNALS-ERROR is 700. Their union covers 9,530 registrations.

### What didn't work

No failed compiler test at this point. SBCL 2.2.9.debian is present. The keyword substring count of 2,901 also catches longer helper names, so the census splits the field into exact names.

### What I learned

Harness and reader support overlap. These data do not predict how many programs will pass after a reader change.

### What was tricky to build

Each later design needs facts from the previous phase. The first cohort can share a word contract now without deciding how native frames should work.

### What warrants a second pair of eyes

Check the lifetime of symbols, closures and transient read results separately from process lifetime.

### What should be done in the future

Record delivery and qualify the live workload before choosing further extractions.

### Code review instructions

Read the design guide, then the CTK-CL-006 inventory and apps/common-lisp/src/index.ts.

### Technical details

All compiler tickets share the source branch. Each commit uses a pathspec. Only the integration owner stages shared manifests.

## Step 2 — Deliver the first five guides and connect live registries

The reviewed roadmap and first four subsystem guides now have individual PDF copies. The next consumer can rely on the real shape of the compiler output.

### Prompt Context

Continuing the implementation and reporting request in Step 1.

### What I did

Read `core.ts`, `resolve.ts` and `analyze.ts`, and compared the three parallel contracts with `world.ts`. Exported the new entry points from the application.

### Why

Compile one occurrence at a time. A read effect can change which symbols are accessible to the next form.

### What worked

The following uploads returned OK in `/ai/2026/12/14/Compiler-Toolkit/Common-Lisp`.

- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/design-doc/01-engineering-an-interactive-common-lisp-implementation.md --name "CTK-CL-ROADMAP Interactive Common Lisp implementation" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-007--persistent-common-lisp-world-and-definition-cells/design-doc/01-object-identity-and-definition-lookup-in-a-live-lisp-world.md --name "CTK-CL-007 Persistent Common Lisp world" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-008--precise-common-lisp-heap-and-collection/design-doc/01-precise-collection-and-stable-references-in-a-persistent-lisp-world.md --name "CTK-CL-008 Precise collection" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer/design-doc/01-reading-and-printing-live-common-lisp-objects.md --name "CTK-CL-009 Reader and printer" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-010--common-lisp-semantic-compiler/design-doc/01-compiling-common-lisp-forms-to-lexical-identities-and-closure-plans.md --name "CTK-CL-010 Semantic compiler" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`

### What didn't work

The 009 and 010 uploads emitted `remote tree has changed, refresh the file tree` during concurrent cloud operations. Both retried and returned OK. Serialize later uploads.

### What I learned

A Collection constructor was available internally, so we could expose it instead of implementing a local view. `2f91345` includes its public behavior and test.

### What was tricky to build

An integration snapshot can include work still changing in another ticket. Track its tree ID independently of the commit.

### What warrants a second pair of eyes

The uninterned symbol table and host-owned code metadata have separate lifetimes. Check both under repeated loading.

### What should be done in the future

Build a redefinition and unwinding workload and run a cross-host checkpoint.

### Code review instructions

Review the index, guides and Gate logs on each ticket.

### Technical details

Parents retain forward reservations until evidence warrants opening the next set.

## Step 3 — Deliver the measured guides and revise the next decision

The VM, first runtime retrospective and first specialization experiment are implemented. The new evidence is organized in the roadmap and on reMarkable. The umbrella stays open for subsequent decisions.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Verified r6834 for 007–011 and r6840 for the storage refactor. See the corresponding ticket logs and the 766-case guard. Reports for 007–010 are in go-go-parc `60c17e5`, 011 in `3865df4`, RET1 in `d049b40`.
- Moved the scalar pilot forward in `9b7b6cc`, kept the later cross-frame review separate and recorded the holdout study from `b7024bc`. Reworked the guide and tasks as the evidence changed.
- Uploaded the updated roadmap with `remarquee upload bundle ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/design-doc/01-engineering-an-interactive-common-lisp-implementation.md --name "CTK-CL-ROADMAP Interactive Common Lisp implementation - first milestone" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`. The measured RET2 upload was `remarquee upload bundle ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/design-doc/01-evaluating-compiler-reuse-after-specialization.md --name "CTK-CL-RET2 Numeric specialization and native scalar reuse - measured edition" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`.
- Staged print chapters via `python3 ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/02-volume.py /tmp/ctk-cl-roadmap.U5r2fy8e`, ran the bundle dry run and checked the PDF with pdfinfo and pdftotext.

### Why

An industrial qualification claim requires a much larger set than this selected corpus. Separating registration, graph reconstruction, selected execution and generated arithmetic keeps the measurements interpretable.

### What worked

`remarquee upload bundle /tmp/ctk-cl-roadmap.U5r2fy8e/*.md --remote-dir /ai/2026/12/14/Compiler-Toolkit --name "CTK-CL Common Lisp - First milestone and complete design guides" --toc-depth 2 --non-interactive --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --pdf-only --output-dir /tmp/ctk-cl-roadmap.U5r2fy8e/wrap` produced 53 pages. `remarquee cloud put /tmp/ctk-cl-roadmap.U5r2fy8e/wrap/*.pdf /ai/2026/12/14/Compiler-Toolkit --non-interactive` returned OK. `remarquee cloud find /ai/2026/12/14/Compiler-Toolkit 'CTK-CL'` confirmed 15 entries including the original guides, six revisions and the complete volume. The list is in sources/remarkable.txt.

### What didn't work

An early `remarquee upload bundle ttmp/2026/12/14/CTK-CL-008--precise-common-lisp-heap-and-collection/design-doc/01-precise-collection-and-stable-references-in-a-persistent-lisp-world.md --name "CTK-CL-008 Precise collection - measured edition" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive` reported `context deadline exceeded`. Its retry succeeded. `remarquee cloud ls /ai/2026/12/14/Compiler-Toolkit/Common-Lisp` listed three identically named folders after the original concurrent uploads. Kept all originals to preserve annotations. The first local preview (`remarquee upload bundle /tmp/ctk-cl-roadmap.U5r2fy8e/*.md --remote-dir /ai/2026/12/14/Compiler-Toolkit --name "CTK-CL Common Lisp - First milestone and complete design guides" --toc-depth 2 --non-interactive --pdf-only --output-dir /tmp/ctk-cl-roadmap.U5r2fy8e`) clipped long shell arguments in the last section.

### What I learned

The installed fvextra package wrapped the long command in a one-command XeLaTeX probe. In the rerendered document pdftotext showed the full paths, including the end of scripts/03-summary.py.

### What was tricky to build

The measured guide copies occupy multiple original folders with the same remote path. A volume in the parent folder gives one unambiguous location.

### What warrants a second pair of eyes

Keep release milestones and actual execution coverage distinct. 34 helper-specialized matches and 34 refusals or missing procedures are separate groups in the 800-case study.

### What should be done in the future

Use the current refusal reasons to draft CL-012. Compare the first expansion across separate submissions and a fresh loading world. Retain the full native review after CL-016.

### Code review instructions

Start with the parent index, then inspect the selection ledger from 011 and the held-out results in RET2.

### Technical details

The full repository checkpoint is tracked in RET2. This step changes documentation and rendering only.

## Step 4 — Reach both Gate hosts through the existing private network

Access from the laptop to `uu.local` had stopped working. The private network's active Linux peers included bling. An SSH hostname query confirmed that bling could resolve uu on its local network. Both existing SSH host keys were required.

### Prompt Context

**User prompt (verbatim)**

> look at tailscale for uu access

**Assistant interpretation** Restore tests on both native hosts without changing global routing.

**Inferred user intent** Recover the Gate access needed to close the cross-host follow-up.

### What I did

- Inspected `tools/gate/src/deploy.ts` at `forward` and `upload`. The socket and both remote tree destinations need a working route.
- Probed `tailscale version`, `tailscale ip -4 bling` and name resolution on the peer. A strict-key SSH jump returned `uu` and `Gate socket present`. `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts` reported both executors up.
- Added `scripts/04-tailnet` with a process-scoped Gate command, a strict SSH route and a transfer optimization specific to new Gate staging directories. Verified a local copy-destination probe transferred one of two files and left independent inodes. No global host settings changed.

### Why

Gate needs a connection to its server and a separate upload to every executor. An override for the socket alone misses the latter.

### What worked

`ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8345863 --no-supersede` passed all 126 items in r6952, tree 7a7da5722113cc4c. Each architecture ran 319 Lisp tests per check mode. Workbench passed 56 per mode on x64. Both typechecks passed. Two timing submissions also downloaded their machine-state records. Checked task `ofqu`.

### What didn't work

`tailscale status` in the sandbox failed with `dial unix /var/run/tailscale/tailscaled.sock: connect: operation not permitted`. Repeated the read-only peer check outside it. Direct `getent hosts uu` and `getent hosts uu.local` did not resolve on the laptop. The original Gate request reported `ssh: Could not resolve hostname uu.local: Name or service not known`.

### What I learned

Plain transfers took 381.4 and 385.4 seconds. The two subsequent timing trees used checksum comparisons and independent destination copies. They took 14.5 and 21.5 seconds on uu. The transfers differed by tree and load.

### What was tricky to build

The Gate subprocess and rsync call SSH separately. The latter can split user and host into separate arguments. The route recognizes both spellings and delegates other targets unchanged.

### What warrants a second pair of eyes

Check that the transfer only takes the optional copy path for Gate uploads. It never writes to previously published trees. Compare the scheduler revision warning with future requests.

### What should be done in the future

Use the verified path for remote work. The user's next request adds a direct route to uu after operator-approved installation.

### Code review instructions

Read `scripts/04-tailnet/README.md` and RET3 `sources/r3-tailnet.txt`. Compare the unmodified host declarations in `.gate.d/01-hosts.ts`.

### Technical details

The client reported runtime b24aba9e4bbc and checkout f00d4eacdefd. The deployed scheduler was left in service. The scripts select transport only.

`docmgr doctor --ticket CTK-CL-ROADMAP --stale-after 30` initially reported `frontmatter delimiters '---' not found` in `scripts/04-tailnet/README.md`. Added the reference metadata and repeated the check.

The repeat reported `missing_numeric_prefix`. Renamed the note to `scripts/04-tailnet/01-usage.md`, updated links and verified the ticket.

## Step 5 — Reach both Gate hosts directly and restore reference comparisons on uu

The user approved each root operation in their own terminal. The temporary route through bling made it possible to arrange permanent membership for uu.

### Prompt Context

> what packages should I install for you on uu? Actually, I launched a tmux foobar that has root capabilities, you can use, to install tailscale so we can have uu in our group. I will approve each commmand by pressing enter

> you can put multiple commands with ; if you want to avoid the back and forth

> any other things while we're at it? things that you are missing / worked around

> Yes, stage the SBCL install

> open the dashboard tunnel so i can view it locally

### What I did

Checked the Jammy release and repository state. Typed each command literally, leaving Enter to the operator. Checked the official signing key against the separately downloaded SHA-256 and the apt source against the expected single entry. Checked package simulations. The operator performed login. Verified the known host key directly over the private network. Removed the jump in `scripts/04-tailnet/ssh`.

### Why

Keep scheduler access working for every agent. SBCL is the reference executable for the isolated x64 jobs.

### What worked

`tailscaled` active, enabled, version 1.106.6. Direct OpenSSH returned the correct hostname. `SBCL 2.1.11.debian` installed. Request r6958 on tree e63279ce2e4f0cc9 passed `cl/inventory` and `cl/real` on uu after a 6.6-second upload. Gate fetched the pinned archive. The other compiler and terminal tools were present. The dashboard delivered a 200 response and an API snapshot with two hosts.

### What didn't work

During login `tailscale ip -4 uu` reported `error looking up IP of "uu": lookup uu on 127.0.0.53:53: server misbehaving`. After login the same command worked. `ss -ltn 'sport = :8731'` in the sandbox reported `Cannot open netlink socket: Operation not permitted`. The authorized host-side listener check succeeded.

### What I learned

The apt solver also selected binfmt-support by default. The reduced plan only installed SBCL. The local reference is 2.2.9 and the remote one is 2.1.11. Track implementation-dependent differences.

### What was tricky to build

Checked the pane, shell prompt and previous step before staging literal input. No Enter key, auth data or login information was supplied by the agent.

### What warrants a second pair of eyes

Verify the [Ubuntu repository instructions](https://pkgs.tailscale.com/stable/#ubuntu-jammy) and the [DNS option](https://tailscale.com/docs/reference/tailscale-cli/up).

### What should be done in the future

Use the client for subsequent reference work. Keep local Gate for an independent SBCL version.

### Code review instructions

Read `scripts/04-tailnet/01-usage.md` and `CTK-CL-014/sources/n14-sbcl-direct.txt`. The dashboard runs in tmux `gate-dashboard-uu`.

### Technical details

Commands staged for user approval, in order.

```sh
curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/jammy.noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg
curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/jammy.tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list
apt-get update -o Dir::Etc::sourcelist=/etc/apt/sources.list.d/tailscale.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0
apt-get install tailscale && systemctl is-active --quiet tailscaled && tailscale up --accept-dns=false
apt-get install --no-install-recommends sbcl
```

The key SHA-256 was `3e03dacf222698c60b8e2f990b809ca1b3e104de127767864284e6c228f1fb39`. Verified the dashboard using `curl -fsS http://127.0.0.1:8731/api/state?window=15m` and a loopback-only bind.

## Step 6 — Integrate the optional native compiler and fifth retrospective

The native compiler and the resulting shared Mid and Run work are on the local integration branch at `19f0de3`. Full ordered language qualification is running on the system branch.

### Prompt Context

Continuing the request in Step 1.

### What I did

Checked the two completed publications against the vault and reMarkable receipts. Merged `4a79176` into the local branch after the two-host checkpoint and recorded the results in the index.

### Why

The fifth review modifies shared compiler and execution code. A language-specific regression replay alone cannot justify the change.

### What worked

r7994 passed 2,655 items and r8054 passed 155. `git diff --stat 4a79176..HEAD -- apps packages tools` printed no changes. The technical reports are on the go-go-parc main branch in `5472576` and `8396e3a`.

### What didn't work

An incidental search `rg -l '^{|\\}$'` in the review index reported `error: repetition quantifier expects a valid decimal`. I repeated the search with the literal string option. No rollout depended on it.

### What I learned

The measured exchange protocol improves transfer costs but the VM remains faster overall. On a complete registry, loading anonymous code during EVAL introduces a separate compiler workload. The next review should examine compile work and the lifetime of host resources independently.

### What was tricky to build

The release candidate was forked before the guide and review articles were complete. Keep proof identities tied to the source under test and compare the production trees after integration.

### What warrants a second pair of eyes

Avoid inferring formal conformance from the successful application runs. Inspect the standard package roles independently of the full RT results.

### What should be done in the future

Complete the two open tickets before making a release decision. Use a follow-up review to measure and simplify the construction of native executables.

### Code review instructions

See the RET5 sources directory and the status of each task in the adjacent ticket.

### Technical details

```sh
git merge --no-ff 4a79176 -m 'Integrate CTK-CL-RET5 shared slot assignment, tail references and native transfers'
git diff --stat 4a79176..HEAD -- apps packages tools
docmgr task check --ticket CTK-CL-ROADMAP --id va35
```

## Step 7 — Preserve the qualification tree and use its findings to choose the next work

The candidate is running long ordered suites on both targets. Four independent failure and optimization studies can proceed on separate worktrees while the original result remains reproducible. I added their dependencies and the combined review to the roadmap.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Recorded the production revision used by CL-018 and linked the new work by ticket ID.
- Compared the first registry receipt, compiler metrics, recovery logs, token examples and build outcomes. Named the question behind each follow-up.
- Kept the scheduling review separate from loop lowering. There is no automatic switch of the default engine.

### Why

A new compiler optimization would otherwise change the registry observation in the middle of the comparison. An independent implementation can still reproduce the candidate before changing it.

### What worked

CL-018 checkpoint r8849 and deployment r8998 passed. The first complete registry profile has a saved receipt. The CL-022 probe at `4a243f8` showed the cost opportunity survives successful arithmetic specialization.

### What didn't work

No failed commands in this step.

### What I learned

The system and language tests provide complementary evidence. The original pressure program directly demonstrates the absence of usable handler room. An ABI-compatible integer operation can still be very slow when surrounded by local control services.

### What was tricky to build

The diagnostic and storage changes both concern condition dispatch. The reader also needs to distinguish allocation failure from malformed source. Preserve each ownership decision when integrating them.

### What warrants a second pair of eyes

Guard against silently turning candidate failure witnesses into green tests by weakening their assertions. Check for an explicit successor expectation.

### What should be done in the future

Close and publish the original system and candidate tickets when their jobs finish. Reconcile new behaviour against those records in the combined review.

### Code review instructions

Start with the new roadmap table and follow each ticket's initial probe from its guide.

### Technical details

```sh
docmgr task add --ticket CTK-CL-ROADMAP --text 'Evaluate RET6 native program entry selection against identical system images and retain the measured policy' && docmgr task add --ticket CTK-CL-ROADMAP --text 'Qualify CL-019 heap recovery, CL-020 readable data and CL-021 compiler diagnostics independently and together' && docmgr task add --ticket CTK-CL-ROADMAP --text 'Compare CL-022 guarded local control against ordinary native execution, VM and SBCL' && docmgr task add --ticket CTK-CL-ROADMAP --text 'Reassess the combined Common Lisp build and publish a new qualification decision against the frozen CL-018 evidence'
```

## Step 8 — Publish the completed system and runtime studies and isolate the next arithmetic experiment

I integrated CL-017 into the roadmap branch at `6570a35`. The release work has distinct controls for the original build, the combined compiler and an experiment prompted by the paired measurements.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Checked the new chapters, the frozen registry comparison in r8844 and the live requests r8993, r9928 and r9935.
- Kept integrated code at `68463ac` with evidence at `ee47129`. Created the separate CL-024 branch there.
- Recorded the RET6 and CL-022 conclusions and the next retrospective on activation and guard ownership.

### Why

The five new compiler studies cover different failure modes. A result from an isolated branch cannot establish how the combined system behaves. A later speed experiment should not change the program under qualification.

### What worked

The independent chapters are in go-go-parc and the revised implementation guides are on reMarkable. The active integration requests have reached both architectures.

### What didn't work

The inspection `ls ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/reference/` found no directory (`No such file or directory`). The roadmap has a design document and a diary. An archival check with `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r5744 | tail -21 |cut -c1-151` returned `gate: no request r5744` for CL-006. Its old ticket has checked tasks and a submission, not the remote verdict. I left that record alone.

### What I learned

The new loop implementation exposed a distinct cost for an arithmetic helper. A source and image probe also showed a forward reference with an existing closure before its pool was registered during image restoration.

### What was tricky to build

The same program body appears on several branches while ticket state differs. The source objects and the separate per-branch evidence both need a recorded identity.

### What warrants a second pair of eyes

Keep the original failure counts and approved scope visible in a deployment decision. Native calls were observed in only a subset of the ordered tests and the implementation contains runtime services.

### What should be done in the future

Complete both qualifications and independently measure the new proof for calls in loops before considering wider optimization.

### Code review instructions

Read the chapter links in the roadmap index, then the frozen release matrix and the combined qualification diary in CTK-CL-023.

### Technical details

```sh
docmgr task check --ticket CTK-CL-ROADMAP --id tsg3,6c6r && docmgr task add --ticket CTK-CL-ROADMAP --text "Qualify CTK-CL-024 arithmetic helpers under live definitions and separately measure the cost of compilation and calls" && docmgr task add --ticket CTK-CL-ROADMAP --text "Review ownership of arithmetic proofs, activation policies and call guards in CTK-CL-RET8 after the interprocedural experiment"
git worktree add -b ctk-cl/024-helpers /tmp/ctk-cl-024-helpers ee47129
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r5744 | tail -21 |cut -c1-151
```
