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
    - Path: repo://apps/common-lisp/package.json
      Note: Private runtime exports and REPL launcher
    - Path: repo://apps/common-lisp/scripts/embed-library.ts
      Note: Derive the embedded library from checked Lisp modules
    - Path: repo://apps/common-lisp/src/systems.ts
      Note: ASDF boot, dependencies, action observations and resume
    - Path: repo://apps/common-lisp/src/world/artifact.ts
      Note: Version and integrity boundaries for files and images
    - Path: repo://package-lock.json
      Note: Exact production workspace targets and resolved versions
    - Path: repo://packages/run/src/native/build.ts
      Note: Node addon, native host compiler and headers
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

A six-name handwritten copy list would work today but could omit tomorrow's dependency. The packaging command will traverse the actual production edges. The qualification runner will separately assert the reviewed set of six names. A new edge therefore changes the package automatically and requires review in the qualification data.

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

The proposed invocation is `node apps/common-lisp/scripts/stage.ts /absolute/fresh-root`. The destination is a new directory owned by the caller. A subsequent `npm ci --offline --ignore-scripts --no-audit --no-fund` in that directory will install the workspace links. Use an empty cache during qualification. A successful installation must never depend on the monorepo's developer packages. Verify both commands through a minimal probe first. Keep the projected manifests private, preserve runtime exports, retain the REPL and document what is intentionally omitted. Exclude repository tests, development-only packages, generated native mappings and prior installations.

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

The application has no previously published version to import. Qualify both directions between the two equal-source roots. Simulate format incompatibility separately by editing only the version bytes of a dedicated copy. [artifact.ts](../../../../../../apps/common-lisp/src/world/artifact.ts) checks the NUL-terminated marker before decoding any payload. Record the reader's expected-format diagnostic. Leave the good specimen untouched. Build a fresh artifact from trusted source and recover the original result. Preserve the original installation and its matching image so a separate rollback worker can still recover the saved state. This experiment does not claim compatibility with an old release. The coordinator owns the independent cross-host transport of actual candidate data.

### Dependent system

ASDF is itself a Common Lisp program. The existing [Systems implementation](../../../../../../apps/common-lisp/src/systems.ts) takes a host filesystem and an explicit grant for read-time evaluation. It reassembles and validates the bootstrap from the upstream file list. Copy the existing pinned `cl-asdf` tree into an isolated application-data directory. Gate must fail clearly if it is absent. The source installation does not bundle this optional external corpus.

Use a provider system that defines a macro, plus a second system whose definition depends on the provider. The client expands that macro into compiled code. A successful provider load alone does not establish that the client sees the correct expansion. Change the provider's definition and check the returned answer and the recorded actions. Compare the new answer with a clean build. Use a separately selected native client to demonstrate the installed backend when compiling all of ASDF would dominate a correctness probe. Identify that selection explicitly. Use the existing image manager's `resume()` path when restoring a booted ASDF world. Rebooting on restoration could repeat initialization.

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
