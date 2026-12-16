---
Title: Building and qualifying an offline Common Lisp source installation
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/docs/install.md
      Note: Operator installation instructions
    - Path: repo://apps/common-lisp/package.json
      Note: Private runtime exports and REPL launcher
    - Path: repo://apps/common-lisp/scripts/embed-library.ts
      Note: Derive the embedded library from checked Lisp modules
    - Path: repo://apps/common-lisp/scripts/stage.ts
      Note: Private lock projection and staged source writer
    - Path: repo://apps/common-lisp/src/systems.ts
      Note: ASDF boot, dependencies, action observations and resume
    - Path: repo://apps/common-lisp/src/world/artifact.ts
      Note: Version and integrity boundaries for files and images
    - Path: repo://package-lock.json
      Note: Exact production workspace targets and resolved versions
    - Path: repo://packages/run/src/native/build.ts
      Note: Node addon, native host compiler and headers
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-roots.mjs
      Note: Two-root setup, toolchain checks and dependency controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-consumer.mjs
      Note: Compiled application and session transfer checks
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-worker.mjs
      Note: Historical and current Lisp artifact readers
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/84-consumer.mjs
      Note: Native application with VM ASDF and cache repair
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/84-example/client.asd
      Note: Depends-on edge under test
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-revision-results.txt
      Note: Initial state disagreement between CTK-IMAGE/2 producers
ExternalSources: []
Summary: Runtime workspace closure, repeatable private source distribution, independent process tests and rollback.
LastUpdated: 2026-12-16T00:49:54.584696396-05:00
WhatFor: Build and exercise the installed Common Lisp compiler with its actual declared dependencies, including native execution and dependent systems.
WhenToUse: Before changing deployment files, release evidence, artifact readers, or a dependency of the private Common Lisp application.
---

# Building and qualifying an offline Common Lisp source installation

## Describe the release precisely

The deliverable here is an offline **source installation** of the private workspace `@go-go-golems/ctk-common-lisp`. Source means that Node reads the checked TypeScript files using the repository's `ctk-source` export condition. A native Lisp compiler is available within this installation. It lowers Lisp through Mid and builds machine code for the executing host. This terminology distinguishes the Node program shipped to the operator from code produced by that program.

The [parent guide](../design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md) calls for reproducible clean builds, a consumer that runs independently of the checkout, real artifact exchange, explicit release limits and a rollback rehearsal. My starting revision is `075da218f7c3d6d9e56793fea19ed791e65b6735`. Subsequent observations must name the actual tree they measure. This work supplies the installation portion of that qualification.

**Supported input domain.** The producer is a trusted checkout with this repository layout, its npm version 3 lockfile and the Common Lisp runtime and supporting workspace sources at one revision. Its dependency closure consists of local npm workspaces with ordinary runtime dependencies and no registry-only, optional, peer or bundled runtime packages. Its consumer is a Linux x86-64 or AArch64 host with an appropriate Node release, npm, and a local C toolchain plus Node development headers for native operation. Document the exact versions observed. The application declares Node 22.18 or later. An installed 22.x release can supply direct evidence for that particular version. It cannot establish results on every intervening release. The installed program executes trusted Lisp source, trusted compiled files, images and host-supplied C bindings. The qualification data use the already pinned ASDF 3.3.7.3 tree and a reviewed provider and client. No registry publication, downloads or execution of unreviewed systems is part of the procedure.

### Why a private source workspace

The simplest installation experiment is to start the REPL in the repository. That can find sibling workspace links, the developer's npm cache, a previously built `dist/` and a global executable. Every one of these could hide a missing input. Copying only `apps/common-lisp` to a new directory has the opposite problem. Node must still resolve the toolkit, the Mid implementation and the execution library.

A public package tarball would create a second distribution contract. The application is private, and several dependencies export TypeScript sources. The toolkit and RV32 package default to generated `dist/` entry points but expose their local TypeScript entry points with `ctk-source`. A source installation can preserve all of these exports while relying on npm to make workspace links. Probe the distinction between an npm workspace and a literal TypeScript file under `node_modules` before relying on direct TypeScript execution outside the checkout.

## Resolve the complete production dependency graph

A workspace is a package in a directory named by the root [package.json](../../../../../../package.json). A package's `dependencies` list the code it needs when running. `devDependencies` describe development tools, type declarations and test-only imports. The [lockfile](../../../../../../package-lock.json) records workspace link targets and versions. These are the production edges at entry, using the short package names to avoid repeating the scope.

```text
ctk-common-lisp
    ├── compiler-toolkit
    ├── ctk-mid ───────────────────► compiler-toolkit
    └── ctk-run
          ├── compiler-toolkit
          ├── ctk-mid
          └── ctk-backend
                 ├── compiler-toolkit
                 ├── ctk-mid
                 └── rv32
```

| Workspace | What a consumer actually needs |
|---|---|
| [apps/common-lisp](../../../../../../apps/common-lisp/package.json) | Public session, compiled-file and image exports, launcher, Node filesystem, C bindings and system loader. |
| [packages/toolkit](../../../../../../packages/toolkit/package.json) | Graph, component and IR APIs under the `ctk-source` condition. |
| [packages/mid](../../../../../../packages/mid/package.json) | Shared IR, verification and optimizations used for native compilation. |
| [packages/run](../../../../../../packages/run/package.json) | Runtime, Wasm utilities and `window` native linker. Include adjacent C sources and headers. |
| [packages/backend](../../../../../../packages/backend/package.json) | Host instruction selection and assembler generation. This is a runtime dependency of `ctk-run` even though Lisp's direct references to the backend are in tests. |
| [packages/rv32](../../../../../../packages/rv32/package.json) | A declared runtime dependency of the backend. Its inclusion in an installation does not request a RISC-V test engine. |

A six-name handwritten copy list would work today but could omit tomorrow's dependency. The [packaging command](../../../../../../apps/common-lisp/scripts/stage.ts) traverses the actual production edges. The [qualification runner](../scripts/81-roots.mjs) separately asserts the reviewed set of six names. A new edge therefore changes the package automatically and requires review in the qualification data.

The first place to look for workspace traversal is [Gate's selector](../../../../../../tools/gate/select.ts). Its `readWorkspaces` combines runtime and development dependencies and drops external names. That behavior is correct for selecting tests. Installation needs the opposite treatment of a missing production dependency. It must identify the missing name and stop. Use the lockfile's own `node_modules/<name>` link records directly. There is no need to implement another npm resolver, semver parser or generic build system. Use npm itself to validate the final projected lockfile and create local links.

```text
visit(package name)
    if already included then return
    follow the link record in package-lock.json
    verify the package identity, version and declared dependencies at its target
    include the workspace directory and its production metadata
    for each name in its runtime dependencies
        visit(name)

visit(@go-go-golems/ctk-common-lisp)
verify the generated embedded library against the authored sources
copy each selected workspace's runtime files with the original relative layout
write a private root package and corresponding production lockfile
record every relative output path with its content digest
```

### Build inputs and output ownership

A source distribution needs the TypeScript implementation, the C and header files used for runtime code generation and the Lisp source loaded by the SQLite binding. The initial tracked `src/` trees contain 312 TypeScript files, five C sources, two headers and one Lisp file. File counts are observations at the starting revision. The build selects by role and validates the independently staged content. It does not depend on this particular total.

The [library generator](../../../../../../apps/common-lisp/scripts/embed-library.ts) reads [the manifest](../../../../../../apps/common-lisp/lib/manifest.json), calculates SHA-256 for each directory-local Lisp source and emits [library-sources.ts](../../../../../../apps/common-lisp/src/world/library-sources.ts). Reuse `embedLibrary()` in the producer. Reject a stale generated module with its path and the regeneration command. Regenerating in place during packaging could silently repair a dirty checkout and hide the release defect.

The invocation is `node apps/common-lisp/scripts/stage.ts /absolute/fresh-root`. The destination is a new directory owned by the caller. A subsequent `npm ci --offline --ignore-scripts --no-audit --no-fund` in that directory installs the workspace links. Use an empty cache during qualification. A successful installation must never depend on the monorepo's developer packages. [81-probe.mjs](../scripts/81-probe.mjs) verifies the npm link and loader behavior before the full consumer tests. Keep the projected manifests private, preserve runtime exports, retain the REPL and document what is intentionally omitted. Exclude repository tests, development-only packages, generated native mappings and prior installations.

Track content using a canonical sequence of relative file paths and SHA-256 digests sorted by path. Root paths, hostnames, timestamps and architecture-specific outputs must stay out of the portable source identity. Hash the source contents in each clean root independently. Compare every expected file and its digest before executing the installed code. Retain tool versions and observations separately from the repeatable payload. This supports a precise same-input source reproducibility claim. It makes no claim about GZip headers, npm cache records, compiled machine instructions or serialized object numbering.

## Qualification procedure

Use two roots with different directory names and independent caches. Never import a package from a harness module still physically inside the checkout when claiming installed behavior. Run each consumer module from its own directory outside the source and build trees. Point the consumer's `node_modules` to exactly one installed workspace. Use `import.meta.resolve` and the resolved file's canonical path to identify where each public entry point came from.

```text
Gate snapshot ───────────────► producer
                                 │
                     ┌───────────┴───────────┐
                     ▼                       ▼
                  release A               release B
                  empty cache A           empty cache B
                     │                       │
                  npm ci                  npm ci
                     │                       │
                consumer A              consumer B
                     │                       │
             compiled file and image ───────►│
                     │◄────── independent output and new state
                     │                       │
                rollback check         incompatible specimen
                                             │
                                        source rebuild
```

### The first consumer

Use the real REPL launcher with [counter.lisp](../../../../../../apps/common-lisp/examples/counter.lisp). The saved closure sees the original incrementing function. The newly created closure uses the replacement decrementing function. The ending packet is `16` then `5`. Assert the actual output through standard input. A successful process exit alone would miss a Lisp diagnostic printed by an interactive program.

A small independent module should do the following, using ordinary public APIs.

```ts
import { Session, native, printer } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const session = new Session()
try {
  const show = printer(session.world)
  const render = values => values.map(x => show.print(x))
  console.log(render(session.evaluate('(values 17 nil)')))
  session.use(native(nativeWindow))
  session.evaluate('(defun next (n) (1+ n))')
  const before = session.describe().native.invocations
  console.log(render(session.evaluate('(next 41)')))
  console.log(session.describe().native.invocations - before)
} finally {
  session.close()
}
```

This example introduces a configuration change on a running session. `Session.use` selects the backend for further compilation. `describe()` observes counters without asking the compiler to make a new program. Confirm that native entries increase while an installed function executes. Use the same compiled function as a named entry when checking the public snapshot example from the parent guide.

For a negative dependency experiment, remove the link of an actual runtime dependency in a disposable installation and start a fresh consumer. Require the loader to identify that dependency. The consumer must not recover an equivalent package from this checkout. Restore the isolated installation with the same offline recipe and replay the same program. Independently exercise a missing production link in the source graph and a stale embedded library.

### Artifact and rollback matrix

An installed Lisp application has several kinds of state. A **FASL** is a compiled file containing the program's Core representation and a relocatable literal graph. An **image** captures live session state. A **native mapping** belongs to the process that loaded machine code. An **ASDF action record** tracks what was compiled under a particular source and configuration. Each needs a different check.

| Input | Writer | Reader and obligation |
|---|---|---|
| Compiled file, CTK-FASL/1 and ctk-cl-core/2 | `session.compile(source, path).encode()` | `CompiledFile.decode(bytes)`, then `session.load(unit)` in another root. Verify array specialization and displacement, cyclic sharing and exactly one initialization. |
| Session snapshot, CTK-IMAGE/2 | `session.image().entry(package, name).save()` after a stateful operation | `restore(bytes, configure)` in a fresh process, then `session.start(...)`. The next result must continue the saved state. Verify that the initializer did not run again. |
| Native program | `native(nativeWindow)` on the producer | Recompile or restore through the consuming host's native backend. Verify invocation there, independent of the writer's mappings. |
| System products | `systems(session.readEval(), files).sources(...).artifacts(cache, revision)` | Load a real provider and client with `:depends-on`. Check `actions().describe()` or `observe` to distinguish cold compile, reuse and changes. |

[82-artifacts.mjs](../scripts/82-artifacts.mjs) exercises the equal-revision case with a VM writer and native reader, then a native writer and VM reader. Each direction runs in both toolkit checking modes. The consumer rejects damaged copies before opening the retained bytes. [artifact.ts](../../../../../../apps/common-lisp/src/world/artifact.ts) checks a NUL-terminated marker, the framed length and the payload checksum. Altering a header alone exercises the first check. An actual runtime revision test also needs a well-framed payload produced by a different compiler.

[82-state.lisp](../scripts/82-state.lisp) separates constants and allocated state. A trusted read-time form produces an immutable displaced octet literal. The runtime creates a fresh writable displaced array and a cell initialized by `LOAD-TIME-VALUE`. A cyclic cons detects loss of identity in another part of the graph. [82-consumer.mjs](../scripts/82-consumer.mjs) implements the following protocol.

```text
writer       compile source, load compiled bytes, advance 40 by 5, save
reader       check transport digests and reject three corrupted copies of each file
fresh load   add 3, then 7 to an initial 40            -> 43, 50
resume       add 3, then 7 to the saved 45            -> 48, 55
rollback     reopen retained state under the writer   -> 48, 55
```

The full packet checks the displaced writable view after wraparound, one initialization, the cycle, aliasing, the octet type and contents. The worker samples native invocations around each named call and checks that native execution entered the backend. The counter itself can change as the compiler evolves. The [local record](../sources/82-results.txt) gives the actual packets. The coordinator separately transfers candidate files between machines.

### Upgrade and rollback with genuine historical files

A useful earlier revision must declare its execution dependency and predate the specialized octet format. Commit `5ba799ba60f330abedc09da7461226276cb8c810` meets both conditions. The first candidate used here is `8a0833b0fab9805ca2916cb4534aefd2835c41c2`. Both packages call themselves version 0.1.0. Their supported payloads differ. Use the source identity and the actual reader checks to choose matching products.

| Reader | Artifact produced by | Observed result |
|---|---|---|
| Historical | Historical | FASL load returns 17. Image continuation returns 22 and 23. |
| Candidate | Historical | `invalid compiled file runtime revision` and `expected artifact format CTK-IMAGE/2` |
| Candidate | Recompiled trusted source | FASL load returns 17. Image continuation returns 22 and 23. |
| Historical | Candidate | `invalid compiled file runtime revision` and `expected artifact format CTK-IMAGE/1` |
| Historical | Retained historical pair after refusal | FASL load returns 17. Image continuation returns 22 and 23. |

[83-shared.lisp](../scripts/83-shared.lisp) uses syntax and state available at both revisions. The writer advances a new cell from 10 to 15 before exporting its entry. The independently loaded FASL starts with a new cell. This explains the difference between 17 and 22 on the same input of 7. Each packet contains a second value of 1 for the single initialization. A rebuild cannot recover mutable user data from an unreadable image. The service operator retains the earlier installation, state, cache configuration and any application data required to continue operation.

Both compiled files use the outer format `CTK-FASL/1`. The payload requires `ctk-cl-core/1` or `ctk-cl-core/2`. A valid checksum and matching outer marker therefore do not suffice to identify a usable file. [83-worker.mjs](../scripts/83-worker.mjs) exercises the real readers. Raw pairs are retained as two gzip and base64 records with lengths and SHA-256 per artifact in [83-before.txt](../sources/83-before.txt) and [83-after.txt](../sources/83-after.txt). The historical and candidate pairs occupy 57,731 and 57,931 bytes in this text representation for the first rehearsal. See the [historical producer](../sources/83-legacy-results.txt), [candidate build](../sources/83-upgrade-results.txt) and [rollback](../sources/83-rollback-results.txt) records for the raw digests and diagnostics.

#### A case the entry point alone missed

Commit `f6fc0494b9427e78724f742453fc9ab062d4ec21` changed the initial world. The interpreter now binds all ten history symbols in a fresh session, registers `STEP` and treats `CONDITION` and `METHOD` as subtypes of `STANDARD-OBJECT`. Running the installation harness with that revision's unmodified compiler sources revealed a specific problem. It accepted the earlier `CTK-IMAGE/2` from `8a0833b`. Both entry-point values were correct, yet the restored environment disagreed with a fresh session.

| Case on f6fc049 | STEP macro available | Bound history variables | CONDITION and METHOD subtypes | Application |
|---|---|---:|---|---|
| Load the earlier compiled file | Yes | 10 | Both | 17, with native entry |
| Resume the earlier image | No | 0 | Neither | 22 then 23 |
| Resume a new image | Yes | 10 | Both | 22 then 23 |

The [comparison log](../sources/83-revision-results.txt) records both digests and the failed assertion. The same predicates agree on each of the [original historical](../sources/83-confirm-old-results.txt) and [original candidate](../sources/83-confirm-candidate-results.txt) matched pairs. This means the image contract needs to identify changes in the initial world as well as changes in its serialized layout. Compiled code still runs correctly in the destination world. A new image marker can preserve the working compiled-file route while refusing the incompatible saved environment.

#### Correct the image selector

The implementation decision after the failed comparison is to advance the image identity to `CTK-IMAGE/3`. A mandatory new marker uses the existing framing check. Trying to repair the saved world in place would need a rule for every overwritten binding and relation, including user modifications that a repair must respect. A marker refuses the incompatible image before reconstruction and lets the application choose a source rebuild or a matched rollback.

Keep the two earlier pairs and generate a third from the reviewed /3 source revision. In the new external regression, independently compare the compiled-file runtime and the image identity. All three installations still use the same FASL framing. The table below specifies which consumers can use a particular product.

| Producer label | Compiled runtime | Image | Intended consumers |
|---|---|---|---|
| `5ba799b` | core/1 | /1 | Both products on the /1 installation |
| `8a0833b` | core/2 | /2 | Compiled code on /2 and /3, image on /2 |
| Current release | core/2 | /3 | Compiled code on /2 and /3, image on /3 |

For a compatible compiled file, load actual bytes in an empty session and invoke the named function natively. For a compatible image, resume and compare both the application results and fresh-world predicates. For a different runtime, require the existing compiled-file revision diagnostic. For a different image marker, require the existing destination format diagnostic. Reopen each preserved matching pair after the mismatch checks.

#### Reproduce with an exact revision

Run the following from a fresh detached candidate worktree containing the ticket scripts, with the installed offline development cache available. Record `git rev-parse HEAD` and the staging manifest digest. For the original candidate verify that `git diff 8a0833b -- apps/common-lisp packages package.json package-lock.json LICENSE` has no changes relevant to the installation. Use the existing Gate client and a tmux session. Replace the local paths with the actual paths on the build machine. Both modes use the same [Gate definition](../gate/83-compatibility.ts).

```sh
ticket=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
old=/tmp/ctk-cl-018-legacy
jobs=/home/manuel/.cache/ctk-gate/gated/local-jobs
candidate=$(pwd)
npm ci --offline --ignore-scripts --no-audit --no-fund
git worktree add --detach "$old" 5ba799ba60f330abedc09da7461226276cb8c810
(cd "$old" && npm ci --offline --ignore-scripts --no-audit --no-fund)

run_install_case() (
  set -e
  cd "$1"
  npm run -s gate -- link "$ticket/gate/83-compatibility.ts"
  trap 'npm run -s gate -- unlink 83-compatibility.local.ts' EXIT
  CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party \
    npm run -s gate -- test --here --base 075da21 --no-supersede --suites "cl/install-$2"
)
run_install_case "$candidate" upgrade
"$ticket/scripts/83-prepare.sh" "$old"
run_install_case "$old" rollback
```

For a fresh candidate production, preserve the checked-in pair first. Move `83-after.txt` to an external work directory **in the disposable checkout only**. With that file absent, `upgrade` verifies the historical refusal, builds the candidate, checks its own bytes and emits two `HISTORY` records. Use the full local worker log, since the summary does not contain the bytes. Confirm its tree and producer digest before selecting the log. Restore the candidate file from the verified records. The following commands show the extraction for a single local producer.

```sh
run_install_case "$candidate" upgrade
log=$(rg -l -F '#gate cl/install-upgrade:' "$jobs"/*/log | xargs -r ls -t | head -1)
rg -v '^HISTORY ' "$log"
rg '^HISTORY ' "$log" > "$ticket/sources/83-after.txt"
run_install_case "$candidate" upgrade
"$ticket/scripts/83-prepare.sh" "$old"
run_install_case "$old" rollback
```

To regenerate the historical fixture, start with a fresh detached historical worktree. Preserve both text files outside the disposable candidate checkout. Run [83-prepare.sh](../scripts/83-prepare.sh) against that historical tree. It checks the exact revision and a clean tracked diff, then copies only the deployment producer, the installation manual and the ticket harness. With no historical pair present, `run_install_case "$old" legacy` invokes the earlier compiler. Extract the records as above, selecting `#gate cl/install-legacy:` and writing `83-before.txt`. The initial candidate check consumes this file. The only material transferred back into the repository is the pair and its evidence. This is an engineering rehearsal against a known commit. No compatibility promise for published versions follows from the result.

### Dependent system

ASDF is itself a Common Lisp program. The existing [Systems implementation](../../../../../../apps/common-lisp/src/systems.ts) takes a host filesystem and an explicit grant for read-time evaluation. It reassembles and validates the bootstrap from the upstream file list. Copy the existing pinned `cl-asdf` tree into an isolated application-data directory. Gate must fail clearly if it is absent. The source installation does not bundle this optional external corpus.

Use a provider system that defines a macro, plus a second system whose definition depends on the provider. The client expands that macro into compiled code. A successful provider load alone does not establish that the client sees the correct expansion. Change the provider's definition and check the returned answer and the recorded actions. Compare the new answer with a clean build. Use a separately selected native client to demonstrate the installed backend when compiling all of ASDF would dominate a correctness probe. Identify that selection explicitly. Use the existing image manager's `resume()` path when restoring a booted ASDF world. Rebooting on restoration could repeat initialization.

[84-systems.mjs](../scripts/84-systems.mjs) builds both clean installations. It copies the pinned ASDF tree and the [two system definitions](../scripts/84-example/client.asd) into a third location granted to the Lisp runtime with `nodeFiles`. Each process receives an absolute host directory and the same source manifest digest. Paths inside Lisp are relative to the grant, so the source names in the compiler are independent of the two installation paths.

```text
/sample/provider.asd                     /sample/client.asd
         │ defines                             │ defines
         ▼                                     ▼
      provider ◄────────── depends-on ─────── client
         │ compile and load                    │ compile with macro
         ▼                                     ▼
    macros.lisp  ─── provider:advance ──► logic.lisp
                                               │ invoke
                                               ▼
                                          client:next
```

[84-consumer.mjs](../scripts/84-consumer.mjs) selects native compilation for source spans beginning with `/sample/`. It leaves the upstream ASDF bootstrap on the VM. This is a deliberate choice for a deployment correctness check. It keeps the system planner unchanged, exercises the native application code, and avoids paying to compile the entire loader on each clean installation. A VM-only test would omit the installed native backend. A native-only global policy is covered separately in the system-loading qualification.

```js
const files = nodeFiles(dataDirectory)
const app = systems(session.readEval(), files)
  .sources('/sample').artifacts('/cache/', sourceManifestDigest)
const events = []
app.observe(event => events.push(event))
app.load('client')
const compiled = events.filter(e => e.operation === 'compile-op' && e.outcome === 'done')
const loaded = events.filter(e => e.operation === 'load-op' && e.outcome === 'done')
```

The application calls `app.resume()` in the image restore callback to reconnect the host service to the already loaded ASDF definitions. A new session instead uses `app.load('client')` to bootstrap, plan and perform actions. The release manifest digest is sufficient here because the selected compiler policy stays fixed. If the application changes pass selection or another build setting, include that setting in the cache revision too. [Systems.artifacts](../../../../../../apps/common-lisp/src/systems.ts) accepts the revision as a string.

| Operation | Completed compile actions | Completed load actions | Observed values |
|---|---|---|---|
| Cold session in A | macros, logic | macros, logic | 41, 42 |
| Same session again | None | None | 43, 44 |
| Image entry in B, then reload | None | None | 45 then 46, 47 |
| New session in B with existing cache | None | macros, logic | 41, 42 |
| Edit the provider at the same write date | macros, logic | macros, logic | 42, 44 |
| Truncate only the compiled client | logic | logic | 42, 44 |
| Clean build in A with an empty cache | macros, logic | macros, logic | 42, 44 |

The initial run in A had toolkit checks off. The two processes in B had checks on. The provider edit changes the macro increment from one to two without changing source length or the Common Lisp write date. The driver verifies that the client action records both `.asd` files and both Lisp sources among its hashed inputs. Rebuilding only the macro definition would leave the client using the earlier increment, which the values would reveal. A clean session and a new cache independently confirm the edited application. See the [x64 record](../sources/84-results.txt) and the [AArch64 worker](../sources/84-arm64.txt).

### Evidence and review order

1. Read the dependency manifests and the library generator. Validate the local source-only npm strategy under Gate before installing a real candidate.
2. Verify the two independent source trees and their consumer resolution paths. Save the command, platform, actual tool versions, content digests, production package set and embedded library digest.
3. Compare exact result packets, named native entries, artifact checks, incompatibility diagnostics and the clean source rebuild. Include the negative test where the missing runtime package is named.
4. Run the installed provider and client through the actual system loader. Keep the dependency action sequence and the comparison with the clean build.
5. Keep scripts, Gate definitions and observations under this ticket. The coordinator repeats the checks against the final merged candidate and owns the resulting support statement.

## Later

- A published npm distribution would require its own export and publication policy. The current application remains private.
- Reproducible executable images or machine binaries require a separate byte-level contract for the host-specific tools.
- Historical reader migration requires a real supported release pair. The current policy is source rebuild or rollback with matched artifacts.
