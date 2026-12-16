---
Title: How CTK runs ASDF and validates a Lisp build
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/asdf.ts
      Note: Upstream CTK-specific implementation branches
    - Path: repo://apps/common-lisp/src/system-facts.ts
      Note: Freshness keys, publication and input observation
    - Path: repo://apps/common-lisp/src/systems.ts
      Note: Boot, action protocol and restored services
    - Path: repo://apps/common-lisp/test/systems.test.ts
      Note: Snapshot and publication consistency tests
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/22-edges.mjs
      Note: Alternative key and undeclared-read experiment
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/23-libraries.mjs
      Note: Library calls and real test operations
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/24-resume.mjs
      Note: Live session restoration and edited definitions
ExternalSources: []
Summary: Running the ASDF planner in a live CTK session and deciding when to rebuild or reinstall its components.
LastUpdated: 2026-12-15T23:58:28.438415063-05:00
WhatFor: Explain the port, the trusted inputs, the build record and a counterexample to a narrower cache key.
WhenToUse: Read before changing ASDF integration, cache freshness, file callbacks or restoration of loaded systems.
---

# How CTK runs ASDF and validates a Lisp build

A one-character edit can leave a Common Lisp program running the old code. In our example the edit changes an increment from `1` to `2`. The caller's source file is untouched. It uses a macro, a definition that produces code while its caller is compiled. Reloading just the edited macro leaves the caller incrementing by one because the old increment is already in its compiled code. This chapter follows the edit through the Compiler Toolkit (CTK) and shows how to decide which files to compile, which definitions to install and which live objects to preserve.

**Supported inputs.** The Node integration runs trusted Common Lisp systems in a private Linux filesystem root on x86-64 and AArch64. The build uses ASDF 3.3.7.3, explicit source directories, standard Lisp source files with one compiled output per file, and a stable set of declared inputs during each operation. The host chooses the compiler revision, supplies the filesystem and authorizes read-time evaluation. The evidence below uses the [pinned sources](../scripts/01-systems.json) and private copies. The public entry point is [`@go-go-golems/ctk-common-lisp/systems`](../../../../../../apps/common-lisp/src/systems.ts).

## 1. An edit whose consequences cross a file boundary

A Lisp **system** groups sources and gives the dependencies needed to build them. ASDF, Another System Definition Facility, reads a Lisp file ending in `.asd` to discover that description. Each constituent file is one **component**. The [SAMPLE definition](../scripts/sample/sample.asd) declares three files in order. A component marked `:serial t` makes each following child depend on its predecessor.

```lisp
(asdf:defsystem "sample"
  :serial t
  :components ((:file "package") (:file "ops") (:file "reader")))
```

[PACKAGE](../scripts/sample/package.lisp) creates a namespace and exports `NEXT`. [OPS](../scripts/sample/ops.lisp) defines the macro `ADVANCE`. [READER](../scripts/sample/reader.lisp) defines the function the application calls.

```lisp
;; ops.lisp
(in-package #:sample)
(defmacro advance (place) `(incf ,place 1))

;; reader.lisp
(in-package #:sample)
(defun next ()
  (advance (car (load-time-value (list 40) nil))))
```

When compiling READER, the compiler calls `ADVANCE` with the unevaluated expression for the first element of a list. The result contains `(incf ... 1)`. When loading READER, the loader evaluates `(list 40)` once for that `LOAD-TIME-VALUE` site. Calls to `NEXT` mutate the first element of the same list. The first two calls return 41 and 42. After changing the increment to two, installing the recompiled READER creates a fresh list. The first two calls then return 42 and 44.

ASDF represents a unit of work as an **action**, a pair consisting of an operation and a component. OPS provides the macro and READER consumes it. Here `(compile-op, reader)` means compiling the consumer, and `(load-op, reader)` means executing its compiled definition in the current Lisp session. The following diagram shows the relevant precedence constraints. It omits intermediate ASDF preparation actions.

```text
define sample
      |
compile package -> load package     namespace available
                         |
                  compile ops -> load ops     macro available
                                     |
                             compile reader -> load reader
                                                   |
                                          call NEXT twice
```

A **compiled file** stores the program and its initialization instructions. CTK uses the extension `.ctkfasl`. A **World** owns the live symbols, functions and heap objects in one session. The compiled file can remain valid while a new World still needs to execute its initialization instructions. Conversely, a World that has already installed the current file should preserve the list. Repeating the load unnecessarily would reset the counter.

## 2. Starting ASDF with explicit capabilities

A filesystem provider controls which files the Lisp program can reach. ASDF's **source registry** is the set of directories ASDF searches for system definitions. An **output translation** maps each build output to its destination under the artifact root.

Stage the upstream ASDF tree under `cl-asdf/` and copy the [SAMPLE directory](../scripts/sample/) to `sample/` inside one private build directory. [The fixture](../scripts/20-fixture.mjs) does this for Gate. The following caller uses Node 22.18 or newer in the repository with the `ctk-source` condition, after `npm install` in the repository root. Start with an empty output directory. All absolute names passed to Lisp are relative to the provider root. The outer host pathname belongs to Node. The `readEval()` call authorizes the Lisp reader to execute forms marked `#.` during input, even before the rest of the file has been read.

```ts
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';

const files = nodeFiles('/srv/private-build');
const session = new Session().readEval();
try {
  const app = systems(session, files)
    .sources('/sample')
    .artifacts('/cache/', 'ctk-cl-017')
    .doc(({ params }) => ({ summary: params.sources.join(', ') }));
  const actions = app.actions();
  console.log(actions.describe());  // [] before boot
  app.load('sample');

  const p = printer(session.world);
  const packet = session.evaluate('(values (sample:next) (sample:next))');
  console.log(packet.map(word => p.print(word)));  // ["41", "42"]

  const built = actions.filter(a => {
    const e = a.describe();
    return e.operation === 'compile-op' && e.outcome === 'done';
  });
  console.log(built.map(a => a.describe().component));
  // ["package", "ops", "reader"]
} finally {
  session.close();
  files.close();
}
```

The evaluator returns a **packet**, an ordered sequence of all Lisp values returned by the last form. The printer turns its words into Lisp notation. The final query selects completed compilations from the history captured during the load.

Use `.sources(...roots)` to extend the source registry before boot. `.artifacts(root, revision)` selects an output directory and authorizes reuse across fresh sessions with the same build policy. The default directory is `/cache/`. Without a nonempty revision, records are private to the originating World and images restored from it. Each revision is the host's statement about the build environment. Change it when altering a compiler option, a custom reader or a host function used during expansion.

`load(name)` delegates to `perform('load-op', name)`, which calls `boot()` before evaluating the request. The methods are synchronous. `perform('test-op', name)` asks ASDF to run the system's test operation. `observe(fn)` receives detached action descriptions during execution. `actions()` returns an ordered live collection whose `describe()` method takes a snapshot. Each filtered collection selects the membership at the instant of filtering. Reading the configuration with `app.describe()` does no source discovery.

### The exact port

UIOP, the Utilities for Implementation- and OS-Portability library distributed with ASDF, supplies the platform operations the system manager needs. [`bootstrap`](../../../../../../apps/common-lisp/src/systems.ts) reads the three variable assignments in the pinned `make-asdf.sh`, checks the path components and concatenates one header, 15 UIOP files and 24 ASDF files in their declared order. The SHA-256 of that unmodified concatenation is

```text
ef71e0481382d3f6f45a7cbb17dd7446597e400cb81b5a4bf02aa85c0bfc6edb
```

This hash identifies the assembled Lisp program. The archive has its own digest in the [fetch manifest](../scripts/01-systems.json). [`asdfSource`](../../../../../../apps/common-lisp/src/asdf.ts) then applies one uniquely matched edit at each implementation branch. CTK evaluates the resulting Lisp program itself. The shell recipe supplies the order only.

| Upstream file in `cl-asdf/` | CTK choice and reason |
|---|---|
| `uiop/common-lisp.lisp` | Add `:CTK` to the supported implementations so the portability code can select CTK branches. |
| `uiop/os.lisp` | Resolve implementation identity, consult the explicit settings list, and use `*DEFAULT-PATHNAME-DEFAULTS*` for the working directory. This keeps path changes within the session. |
| `uiop/pathname.lisp` | Support `:UNSPECIFIC` as a pathname type, construct a neutral physical pathname without passing a missing home directory as defaults, and preserve the session's working directory when defaults are omitted. |
| `uiop/image.lisp` | Report an empty raw command line. The embedding program supplies its own arguments. |

`Systems.boot` installs `:UNIX`, `:LINUX`, the machine type and `:ASDF-UNICODE` as reader features. A reader feature controls the forms selected by `#+` and `#-`. UIOP sees a cache directory, `/data/` and `/config/` in a Lisp association list. The source registry and output translations ignore inherited configuration. For example, the [x86-64 boot trace](../sources/20-boot-results.txt) reports `ctk-0.1.0-linux-x64` and a working directory of `/`. The port provides no general host environment lookup, package download or subprocess execution. ASDF registry lookup, dependency resolution, conditions, method dispatch and planning stay in the upstream program.

A precomputed file order would handle SAMPLE. It fails as a general solution because an ASD is executable Lisp. [The branch experiment](../scripts/22-edges.mjs) includes one component selected by `:ctk`, another absent by the opposite condition, and a method that increments a counter on each test operation. Running a different implementation to obtain the order would use that implementation's reader features and active package definitions.

## 3. How a plan reaches the compiler

ASDF uses the Common Lisp Object System (CLOS). A CLOS generic function chooses methods using the classes of its arguments and, where specified, their identities. An `:around` method can run code before and after the other applicable methods. Calling `CALL-NEXT-METHOD` preserves the rest of that dispatch. This lets CTK observe real application methods, including ones supplied by an ASD.

The Lisp definitions near the end of [`systems.ts`](../../../../../../apps/common-lisp/src/systems.ts) install observers on `DEFINE-OP` for systems, `COMPILE-OP` and `LOAD-OP` for Lisp source files, and `TEST-OP` for systems. There are two distinct interception points.

- `ASDF:OPERATION-DONE-P` consults ASDF's usual rules first. When they permit reuse, CTK can require additional evidence. A missing output already rejected by ASDF can go straight to execution without a separate CTK stale event. Test operations keep their own scheduling rules.
- `ASDF:PERFORM` brackets actual execution. `MULTIPLE-VALUE-PROG1` preserves every returned value and `UNWIND-PROTECT` records completion when Lisp leaves the method, including a nonlocal exit such as `THROW`. The [inline method probe](../scripts/20-port.mjs) tests an ordinary call, a throw caught by the caller and a following method that returns `2`, `NIL` and `:READY`.

The observer receives `current` and `stale` for freshness results and `done` or `failed` for completed calls and abnormal exits. An action can have more than one freshness check. The [probe trace](../sources/29-presence-evidence.txt) records the sequence `done, failed, done` across the three calls.

A host procedure registered through `session.platform().install` receives Lisp words, the runtime's representations of Lisp values. It converts pathnames, features and the previous build's identifying digest into data for [`SystemFacts`](../../../../../../apps/common-lisp/src/system-facts.ts). A second procedure reports completion. These calls are synchronous within the Lisp execution that requested the action.

```text
Systems.load("sample")
  -> ASDF:OPERATE "load-op" "sample"
      -> ASDF resolves systems and visits prerequisite actions
      -> ASDF:OPERATION-DONE-P
          -> upstream decision, then CTK evidence
      -> ASDF:PERFORM when needed
          -> CTK opens an action record
          -> CALL-NEXT-METHOD
              -> UIOP compilation or ordinary Lisp LOAD
              -> session.onCompile reports successful compilation
          -> CTK finishes the record, emits an event
```

[`file-loader.ts`](../../../../../../apps/common-lisp/src/world/file-loader.ts) implements the Lisp file operations. [`unit-wire.ts`](../../../../../../apps/common-lisp/src/world/unit-wire.ts) encodes CTK's Core representation, an intermediate program with explicit bindings and operations, together with references to shared literal data and initialization steps. The file format is `CTK-FASL/1` and the program revision for these examples is `ctk-cl-core/2`. A loader checks the representation, reconstructs the module's values in its own World and produces executable code for that World. The stored bytes contain no live pointers to the compiler's heap.

For the native runs the harness boots ASDF, then selects the native backend before compiling the libraries, test code and callers. ASDF's own bootstrap definitions still run on the bytecode machine. In both cases the Lisp methods and dependency analysis are the same.

## 4. What constitutes sufficient evidence for reuse

The pathname `/cache/sample/reader.ctkfasl` locates a compiled file. It says little about how that file was produced. Call the compiled file the **object**. A **compilation key** is a digest calculated from the inputs to its build. A neighboring record named `reader.ctkfasl.inputs` binds that key to a second digest calculated from the actual object. The first digest checks whether we requested the same computation. The second checks which bytes we obtained.

### The inputs come from the action graph

`CTK::%SYSTEM-INPUTS` calls `ASDF/PLAN:MAP-DIRECT-DEPENDENCIES` on the current operation and component. It first visits prerequisite actions, then collects the pathnames returned by `ASDF:INPUT-FILES`. It visits each operation/component pair once and preserves first occurrence order for files. Here is the resulting list for READER after changing the macro, with SHA-256 prefixes from the [actual trace](../sources/29-trace.txt).

| Path | Digest prefix | Why the compiler cares |
|---|---|---|
| `/sample/sample.asd` | `440618c0` | The system definition chooses the graph. |
| `/sample/package.lisp` | `5b3d3e18` | Package definitions affect the identity of symbols read later. |
| `/cache/sample/package.ctkfasl` | `b5e0128d` | Loading this producer establishes the current namespace. |
| `/sample/ops.lisp` | `19c30d4d` | The macro's definition contains the edited increment. |
| `/cache/sample/ops.ctkfasl` | `4d708b30` | This is the producer installed before compiling READER. |
| `/sample/reader.lisp` | `fd2b724f` | The consumer still contains the original call. |

The digest inputs include producer objects as well as their sources. A provider can be rebuilt under a different configuration even if its source is unchanged. The host starts with paths supplied by this plan and hashes their current contents. Reading a list of paths from an old record would let an obsolete graph decide which dependencies count.

### The key and record have different jobs

The following is pseudocode for the tested policy. A host revision denotes the caller's build settings. The compiled file runtime is the decoder's required program revision. The optional `world` field identifies a restricted record. `H` denotes SHA-256 of the bytes or an ordered JSON encoding. The full keys, pathnames and digests are retained in the implementation.

```text
registry = H(bootstrap digest, method digest,
             bootstrap root, source roots, artifact root)
policy = H(registry, host revision)
inputs = [(path, H(read(path))) for path in ordered dependencies]

key = H(compiled file runtime, policy, patched ASDF digest,
        operation, component, reader state, inputs, output)

record = {key, compiled file runtime, policy, patched ASDF digest,
          reader state, inputs, [output, H(compiler output)], world?}
```

Reader state includes the implementation identifier, `*READ-EVAL*`, readtable case, default float format, read base and the package and name of each symbol in `*FEATURES*`. The host revision covers other compiler or reader changes the integration cannot observe. A portable key for arbitrary Lisp programs cannot be inferred simply by inspecting source files. A macro can inspect external state, call a host function or create definitions for later compilations.

[`SystemFacts.check`](../../../../../../apps/common-lisp/src/system-facts.ts) independently reconstructs the record using the current inputs and object digest. For a managed single-output Lisp compilation, its decisions reduce to the following rules.

1. An absent record, missing input, changed key, missing object or inconsistent object/record pair requires compilation.
2. A compile-only effect can matter even when a compiled file is intact. An `EVAL-WHEN` form restricted to `:COMPILE-TOPLEVEL` can change the compiler's state without adding an equivalent load-time instruction. CTK records the originating World for such compilations. A fresh World must compile them again.
3. A file operation can reveal an input outside the dependency graph. For an observed undeclared read, CTK declines to publish reusable evidence. The next plan must revisit that compilation. This avoids inferring permissions or dependencies from a previous run.
4. For a load or system definition, a separate table in Lisp, `CTK::*SYSTEM-INSTALLED*`, stores the key associated with the file installed in this World. A changed installed key can require reloading even when the modification time is unchanged. ASDF's own completion state determines whether installation has happened at all.

The [independent-branches experiment](../scripts/22-edges.mjs) contains `SETUP`, which sets a compiler variable to 17 at compile time only. A fresh World recompiled just that component among eight participating files. The other seven compiled objects were reusable. The same experiment changes a file read by `#.` at read time from 7 to 9. CTK observes the undeclared input and the resulting function returns 9 on the second build.

A second file exposes a less obvious dependency. This function uses `PROBE-FILE` to ask whether a flag exists. The expression after `#.` runs while reading the source. It leaves the literal number zero or one in the resulting definition.

```lisp
(defun feature-value ()
  #.(if (probe-file "/cache/build-flag") 1 0))
```

Initially CTK ignored every file status query below the artifact root because UIOP checks its own output paths during a build. The [reproducer](../sources/29-presence-evidence.txt) exposed stale reuse. The first build saw a missing flag. Creating the flag and changing the other file from 7 to 9 produced `(9 0)` where a fresh build would produce `(9 1)`. The fix narrows the output exemption to the destination and its parent directories. The compiler's temporary is identified by its completion callback. Both builds now report `undeclared reads /cache/build-flag` and the second one observes the flag. The corrected experiment passed [locally](../sources/29-fixed.txt) and [on x86-64 and AArch64](../sources/29-real.txt) in both toolkit check modes.

### Publication and concurrent writers

UIOP can ask the compiler to write a temporary name and later rename it to the translated destination. The observer therefore records the digest of the compiler's temporary on successful completion. The integration compares the final object to that digest, rechecks the inputs, and only then publishes the record using a sibling temporary and rename. A process interrupted between the two publications may leave a partial pair. The next check requires consistency of both files before it permits reuse.

A second writer can also replace the object after planning. CTK compares the selected object digest again when beginning a dependent action and validates the open file handle before reading the planned input. [The unit tests](../../../../../../apps/common-lisp/test/systems.test.ts) deliberately replace the object at each boundary and change a source during compilation. The checks detect disagreement without certifying another writer's bytes.

A digest checks agreement with expected bytes. Writers capable of replacing both files can manufacture that agreement. Use a trusted private root, stable inputs during a build and distinct output roots for concurrent builds with different policies. Do not modify a file being read in place. The provider does not offer transactional snapshots of the whole graph.

## 5. Reading the invalidation trace

[`21-sample.mjs`](../scripts/21-sample.mjs) compiles SAMPLE, opens it again in the original World, opens it in a second World and applies several edits. It restores each edited file's original modification time. [The Gate verdict](../sources/29-lifecycle.txt) covers both toolkit check modes. The table summarizes the completed actions from [the first trace](../sources/29-trace.txt), recorded on Gate tree `085471fe14f2a062`. The digest prefixes identify that run. Future compiler revisions can change them. The columns for compilation and installation concern the three source files.

| Request | Compiled | Loaded | Two calls to NEXT |
|---|---|---|---|
| Empty cache | PACKAGE, OPS, READER | PACKAGE, OPS, READER | 41, 42 |
| Same World, unchanged | None | None | 43, 44 |
| Fresh World, same files | None | PACKAGE, OPS, READER | 41, 42 |
| Change OPS from 1 to 2 | OPS, READER | OPS, READER | 42, 44 |
| Truncate READER's object | READER | READER | 42, 44 |
| Remove READER's object | READER | READER | 42, 44 |
| Remove READER's record | READER | READER | 42, 44 |
| Add a version to SAMPLE's ASD | PACKAGE, OPS, READER | PACKAGE, OPS, READER | 42, 44 |
| Change the compiler revision | PACKAGE, OPS, READER | PACKAGE, OPS, READER | 42, 44 |

Focus on the fourth row. The trace below selects operation, component, outcome, reason and key prefixes. The two `stale` lines are separate queries for the same action.

```text
compile-op  package  current  db35753e
compile-op  ops      stale    inputs changed           ed5cf6a2 -> a2101719
compile-op  ops      stale    inputs changed           ed5cf6a2 -> a2101719
compile-op  ops      done     inputs changed           ed5cf6a2 -> a2101719
load-op     ops      done     installed input changed 5eab921b -> 56a63306
compile-op  reader   done     inputs changed           20237219 -> 27919c5d
load-op     reader   done     installed input changed 420c5413 -> 55d0c324
SAMPLE 42 44
```

ASDF checked PACKAGE and accepted its existing object. The new source digest for OPS changed the compilation key even though the timestamp was the same. The new object changed the installation key, so its macro became available before the consumer compiled. The previously recorded inputs for READER could no longer justify reusing its old expansion. Two completed compilations produced the correct new values. Counting every visit or every failed freshness query would give a different answer.

### Why tracking only the direct macro definition fails

The next experiment asks whether a narrower key could save work. [`22-edges.mjs`](../scripts/22-edges.mjs) creates a system with a macro that looks up a helper function when the compiler invokes it. The edited function and the macro reside in different files.

```lisp
;; amount.lisp
(defun amount () +base+)

;; macro.lisp
(defmacro advance (x)
  (+ x (funcall (symbol-function 'amount))))

;; consumer.lisp
(defun value () (+ (advance 40) #+bonus 10 #-bonus 0))
```

Start with `+BASE+` equal to one and `:BONUS` absent. The compiler sees a macro invocation named `ADVANCE`. The macro computes the number 41 during expansion. The resulting function body retains that number. The experiment archives this consumer and computes a candidate key from its source, the names of macros observed during expansion and the source defining `ADVANCE`.

```text
BASE -> AMOUNT -> MACRO -> CONSUMER
                            ^
UNUSED ---------------------+
INDEPENDENT     (a separate branch)
```

Changing INDEPENDENT recompiled one file and left the consumer's function identity intact. Changing UNUSED, a declared prerequisite that the consumer does not actually call, recompiled UNUSED and CONSUMER. That is one avoidable consumer compilation in this case. The narrower key remained unchanged.

Now change AMOUNT to `(defun amount () (+ 1 +base+))`. Neither the consumer nor the macro source changed. The same candidate key still matches, although the next invocation of the macro produces 42. [The experiment log](../sources/22-edges.txt) records both the conservative rebuild and an intentional load of the archived consumer.

```text
indirect-edit compiled amount,macro,consumer packet 42 20 5 17 NIL
direct-provider candidate 6684acaf... reused 41 expected 42
```

The packet records the consumer result, the unrelated function's result, the test method's invocation count, the compile-only variable and whether the consumer still has the previous function identity. The candidate would have saved a compilation for the UNUSED edit. Reusing its archived object after the AMOUNT edit returned 41. This is a counterexample to that rule. The production key therefore retains the transitive inputs. Incremental and clean builds following a constant edit also agree on 54 in the same experiment.

## 6. Restoring an installed system

A session **image** records a live program, including the list modified by `NEXT` and the table of installed keys. The receiving process supplies its own file capability. [`24-resume.mjs`](../scripts/24-resume.mjs) saves SAMPLE after calls 41 and 42, moves the ASDF source tree out of its original location, then restores the image. In the caller from section 2, save the bytes with `const image = session.image().save()` after the calls and before closing the session. For this restoration example, open `files` again with `nodeFiles` on the same private root and use the same `systems` import.

```ts
import { restore } from '@go-go-golems/ctk-common-lisp';
import type { Systems } from '@go-go-golems/ctk-common-lisp/systems';

let app!: Systems;
const reopened = restore(image, fresh => {
  app = systems(fresh.readEval(), files)
    .sources('/sample')
    .artifacts('/cache/', 'ctk-cl-017')
    .resume();
});
try {
  app.load('sample');
} finally {
  reopened.close();
  files.close();
}
```

`resume()` reattaches the named host procedures without evaluating source in the restore callback. The restored ASDF installation owns the registry and prior completion state. The first action validates the configured roots against the saved signature. Redirecting just the output root was rejected in the [restore trace](../sources/29-trace.txt).

With the original roots the first call to `app.load` compiled nothing. The two subsequent calls returned 43 and 44, proving that the existing list survived. Editing OPS then recompiled OPS and READER and returned 42 and 44. This tests preservation of a live value and the ability to replace its definition after restoration.

## 7. What the library tests establish

Alexandria supplies general-purpose functions such as statistics over sequences. CL-PPCRE compiles regular expressions into scanners that report matches and captured subexpressions. A library can install successfully and still return the wrong captures or statistics. The [library checks](../scripts/23-libraries.mjs) separate direct calls from upstream test operations. SBCL, a separate Common Lisp implementation, runs the [reference workload](../scripts/23-reference.lisp) in its own source copy. Only the CTK run uses the CTK platform branches.

| Workload | Check |
|---|---|
| Alexandria | `IOTA`, `FLATTEN` and `MEAN` return `(3 4 5 6)`, `(A B C D E)` and `7/3`. Its ASDF test operation runs the registered suite twice. CTK has 250 applicable tests per pass. SBCL adds the `#+SBCL` case `GAUSSIAN-RANDOM.2`. |
| CL-PPCRE | `SCAN` returns offsets and register vectors, `SCAN-TO-STRINGS` preserves an unmatched group as `NIL`, and one scanner is reused for three inputs including a miss. |
| CL-PPCRE test files | The pinned Perl input has 1,629 forms. Upstream skips 636, 638, 662, 790 and 1439, leaving 1,624 checks. The simple file contains 80 forms evaluated by Lisp. |
| Optimized character tests | Upstream creates random predicates at probabilities 0, .001, .01, .1 and 1. It compares six implementations for representable characters across `CHAR-CODE-LIMIT`. A full test verdict also requires this group to succeed. |

Alexandria's RT test framework prints each registered test name as it runs. The [name inventory](../sources/29-rt-counts.txt) covers two architectures, two execution backends, two toolkit check modes and two RT passes per mode. All 16 passes printed the same 250 distinct test names and ended with `No tests failed.` The 4,000 observations represent repeated execution of those 250 cases. [`29-rt-evidence.sh`](../scripts/29-rt-evidence.sh) reads the four complete compressed logs in `sources/29-rt-*.txt.gz` to reproduce the inventory.

The table specifies the checks. A passing scanner probe alone establishes no test-suite verdict. The file counts come from [the reference enumeration](../sources/23-packets.txt). The upstream runner emits a progress mark before every tenth read attempt, including the one that reaches end of file. The CTK checks require the upstream group results or the successful test summary and the ASDF event. Gray Streams is the CLOS protocol that lets Lisp-defined streams implement reading, writing and related operations. The [Gray Streams port](../scripts/12-gray-port.mjs) supplies CTK-specific branches in private copies of Trivial Gray Streams. CL-PPCRE's test code reads the actual test files through Flexi Streams, which uses that stream protocol. CL-PPCRE's tests and scanner remain unchanged.

The [separate group results](../sources/28-ppcre-counts.txt) distinguish file coverage from the exhaustive character test. Gate request `r8351` loaded `cl-ppcre/test` explicitly, then called `SIMPLE-TESTS` and `PERL-TEST` directly. Both returned true on x86-64 and AArch64, under the VM and the native backend, with toolkit checks off and on. The two files contribute 1,704 applicable cases per pass and 13,632 case executions across the eight passes. The standalone verbose VM run of `TEST-OPTIMIZED-TEST-FUNCTIONS` reported each probability and returned true. [The extraction script](../scripts/28-ppcre-evidence.sh) reads the compressed Gate logs without modifying upstream output. In the verbose log, the final probability runs directly into the printed return packet because the upstream formatter omits a trailing newline.

The two loops in the pinned `cl-ppcre/test/tests.lisp` serve different purposes. `RANDOM-TEST-FUNCTION` constructs a lookup table for a randomly selected subset of characters. `TEST-OPTIMIZED-TEST-FUNCTIONS%` then asks `CREATE-OPTIMIZED-TEST-FUNCTION` in `chartest.lisp` for six variants. `NIL` reuses the original predicate. `:HASH-TABLE` and `:CHARSET` construct membership tables. Their starred variants can represent a dense set by storing its complement. `:CHARMAP` uses a bit vector. The probability 1 case forces both complement choices. Each variant must agree with the original predicate on the truth of the result for every representable character.

CTK sets [`CHAR-CODE-LIMIT`](../../../../../../apps/common-lisp/src/world/integers.ts) to 1,114,112. [`CODE-CHAR`](../../../../../../apps/common-lisp/src/world/strings.ts) returns `NIL` for the 2,048 surrogate codes from `#xD800` through `#xDFFF`. Upstream skips those codes. A successful sweep therefore implies `(1,114,112 − 2,048) × 6 × 5 = 33,361,920` result comparisons. This count follows from the loops, separate from the work of building each representation. Each sweep samples five subsets. It covers every representable character for those subsets, while leaving other possible subsets untested.

### Eager loading and direct TEST-OP

The earlier VM jobs on [AArch64](../sources/25-eager-vm-arm64.txt.gz) and [x86-64](../sources/25-eager-vm-x64.txt.gz) explicitly loaded `cl-ppcre/test` before requesting `TEST-OP` on `cl-ppcre`. The [integrated VM run](../sources/28-vm-integrated.txt.gz) on tree `9d95395d1137c6a6` invoked `TEST-OP` directly in fresh ASDF sessions on [AArch64](../sources/28-direct-vm-arm64.txt.gz) and [x86-64](../sources/28-direct-vm-x64.txt.gz). All four jobs reported `All tests passed.` followed by completed `test-op cl-ppcre/test` and `test-op cl-ppcre` actions with toolkit checks off and on. In each eager trace, 43 files compiled and loaded twice per mode. CL-PPCRE installs `:CL-PPCRE` in `*FEATURES*` during loading. Starting another operation therefore asks ASDF to recheck the build under a different reader configuration. Both direct traces show 43 compilations and 43 loads per mode. These counts describe action order across different code revisions. They do not measure a speedup.

The [overall verdict for `r8285`](../sources/25-full-remote.txt.gz) was a failure. The two VM jobs and two native Alexandria jobs passed, while the two original native CL-PPCRE jobs exhausted the JavaScript heap. [AArch64](../sources/28-native-full.txt) completed 86 compile actions and 85 load actions. [x86-64](../sources/25-eager-native-x64.txt.gz) completed all 86 compile actions and 86 load actions, then printed two progress dots in the Perl suite. The [isolated lifetime experiment](../scripts/49-window.mjs) found that holding onto an executable also retained two copies of its Mid program. The correction in `1116b1c` separated construction of the published handle from the function that owned those copies.

[The native reload experiment](../scripts/49-reload.mjs) keeps the eager load sequence and runs an actual scanner after each load. With the correction, [x86-64](../sources/49-reload-x64.txt) and [AArch64](../sources/49-reload-arm64.txt) both compiled 43 files, recompiled 43 files, then compiled zero. [The Gate verdict](../sources/cl17-reload.txt) used the ordinary JavaScript heap limit. This experiment checks retention across repeated builds. The direct `TEST-OP` jobs separately evaluate the upstream suite. A combined eager load followed by the complete native `TEST-OP` has not been repeated since the fix. The [local x86-64 VM job](../sources/25-eager-vm-local.txt.gz) did complete that sequence with both check settings.

[The native Gate request](../sources/28-native-fixed.txt.gz) on tree `bf100d2f7593166b` passed the complete direct `TEST-OP` on both targets. Each job ran twice, once per toolkit check mode. Each pass reported 43 compile events, 43 load events, entry into all three test groups, the upstream success message and completion of both ASDF test actions. The native request incorporated the executable lifetime correction in `1116b1c`. The integrated VM request ran later on a different tree.

The harness boots ASDF on the VM, calls `session.use(backend)`, reads the invocation counter and requests `app.perform('test-op', 'cl-ppcre')`. After checking the scanner, stream and test results, it reads the counter again. The lines marked `Post-load native invocations` report that difference.

| Target and raw observations | Checks off | Checks on |
|---|---:|---:|
| [x86-64, j8360](../sources/28-direct-native-x64.txt.gz) | 1,128,655,594 | 1,131,008,376 |
| [AArch64, j8361](../sources/28-direct-native-arm64.txt.gz) | 1,128,187,339 | 1,131,792,505 |

The interval includes execution of the library build, suite and probes. The test constructs random character subsets separately on each run. The numbers establish native activity and carry no information about elapsed time. The direct results give eight full upstream passes across two architectures, two execution engines and two check settings.

Use [the event counter](../scripts/25-test-op-evidence.sh) to reproduce [the observed action counts](../sources/25-test-op-counts.txt). The script distinguishes entry into each test group from the single Lisp success summary and the two ASDF completions. A fatal error produces a partial row. An incomplete row describes how far execution progressed.

### A consumer of both libraries

[EVENT-REPORT](../../../../../../apps/common-lisp/examples/event-report/event-report.asd) uses both application libraries. Its scanner extracts the service, status and duration from each accepted line. The summary function groups requests and calculates mean and median latency. [The workload](../scripts/26-application.mjs) reduces the slow-response threshold from 400 to 200 milliseconds with the source timestamp preserved.

```text
before   ("api" 3 1 1 300 249)
after    ("api" 3 1 2 300 249)
```

The columns give service, request count, server errors, slow responses, mean and median. The [captured packets](../sources/27-report.txt) show both outcomes, including the other services and rejected line 3. The edited caller also ran after image restoration. [The two-host verdict](../sources/27-confirm.txt) and [selected native logs](../sources/29-native-libraries.txt) record these checks separately from the much longer CL-PPCRE character tests. The first build of this system compiled 43 sources. CL-PPCRE advertises `:CL-PPCRE` by modifying `*FEATURES*` at load time, so a second operation revalidated the reader state and compiled 43 files again. A third unchanged operation compiled zero. The threshold edit then rebuilt only RULES, PARSER and SUMMARY. An experiment that immediately edited the source after the first load would have attributed a reader-state change to the edit.

## 8. Reproducing and investigating a discrepancy

In a checkout of this ticket, link the [ASDF gate script](../gate/64-asdf.ts) in your worktree. It registers the upstream data fetch and targeted suites. Gate schedules each test request and records the verdict and job logs. The repository's [Gate guide](../../../../../../tools/gate/docs/user-guide.md) describes scheduling and trace collection. This command sequence selects the small lifecycle checks, using the ticket branch's original base.

```sh
ticket=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration
npm run gate -- link "$ticket/gate/64-asdf.ts"
npm run gate -- test --base 54feebc --no-supersede \
  --suites cl/asdf-boot,cl/asdf-sample,cl/asdf-edges,cl/asdf-resume
```

When a result differs, first identify the earliest wrong observable value. Then inspect the corresponding `done` events and compare each changed key with its input paths. A stale expansion calls for an inspection of the macro's producer path. A reset counter calls for an inspection of LOAD. A missing test result calls for the test-system method and its upstream assertions.

The larger suites `cl/asdf-events`, `cl/asdf-events-reference` and `cl/asdf-native-events` cover the two-library caller. `cl/asdf-ppcre-files` and `cl/asdf-native-ppcre-files` isolate the file-based tests. `cl/asdf-ppcre-upstream` and `cl/asdf-native-ppcre-upstream` request the full test operation. Keep the separate demands when diagnosing a slow character sweep so that the other groups can report their own verdicts.

### Later

- Custom operations with multiple generated outputs need a declaration of all output identities before they can share this single-output cache policy.
- Reuse across more compile-time side effects would require recording and replaying the relevant effects. The current policy recompiles in a new World.
- Broader UIOP host services require explicit capabilities from the embedding application and their own integration checks.
