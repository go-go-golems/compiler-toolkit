---
Title: Specialized octet vectors for bivalent Gray stream I/O
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/arrays.ts
      Note: Descriptor grammar and public array element selection
    - Path: repo://apps/common-lisp/src/world/artifact.ts
      Note: Shared envelope length and integrity checks before payload decoding
    - Path: repo://apps/common-lisp/src/world/file-loader.ts
      Note: Borrowed octet and character stream loading with ordinary dynamic bindings
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Typed leaf storage and field validation
    - Path: repo://apps/common-lisp/src/world/image-arena.ts
      Note: Whole-world storage encoding
    - Path: repo://apps/common-lisp/src/world/types.ts
      Note: Type inclusion and public compound specifiers
    - Path: repo://apps/common-lisp/src/world/unit-wire.ts
      Note: Compiled-file literal records
    - Path: repo://apps/common-lisp/test/compile-file.test.ts
      Note: Ownership, short reads, non-local exits and malformed frame cases
ExternalSources: []
Summary: Preserve binary element types and certify octet data in runtime arrays, compiled files and saved worlds.
LastUpdated: 2026-12-15T23:36:47.38693509-05:00
WhatFor: Explain and fix the upstream Flexi Streams sequence failure at its array representation boundary.
WhenToUse: Before editing array type upgrading, specialized storage or a persistent array record.
---

# Specialized octet vectors for bivalent Gray stream I/O

## The result to reproduce

A bivalent stream accepts both characters and binary values. Its bulk methods must decide how to interpret the supplied sequence. In a UTF-8 stream, byte values 206 and 187 describe one character, λ. A two-byte target should receive both octets. A character target should receive one character. The stream can choose the right operation only when the compiler and runtime preserve useful information about the array.

This is an addendum to the [file and system design](01-loading-versioned-compiled-files-and-complete-lisp-systems.md). The existing stream protocol already accepts the original sequence and explicit bounds. This work changes the array representation and its persistence. It does not add a Flexi-specific compiler operation.

### Evidence from the pinned systems

The CTK port uses one implementation feature branch in [Trivial Gray Streams](../scripts/12-gray-port.mjs). Its generic methods forward bulk operations between the TGS and CTK calling conventions. The Flexi sources and their tests run unchanged. ASDF discovers and compiles both systems in a private file provider.

- [The first full TGS operation run](../sources/19-tgs-log.txt) passed all 23 invocation checks. Two sequence calls share one list entry in RUN-TESTS. The current [runner](../scripts/12-gray-systems.mjs) counts printed invocations as well.
- [The larger Flexi run](../sources/19-corpus-log.txt) passed exact byte comparison of Russian KOI8-R with carriage returns to UTF-8 with line feeds, and Mac-formatted UTF-8 input to Mac Roman with CRLF. Seven upstream suites completed. Sequence input then returned the wrong middle section of an octet vector. A bulk output call eventually reached CHAR-CODE with an integer at `encode.lisp:10790`.
- [The isolated probe](../scripts/13-specialize.mjs) reproduces both dispatch decisions in a fresh session. [The initial result](../sources/13-before-log.txt) shows general element type T, both binary predicates false, and an accepted write of 256.

```lisp
(deftype octet () '(unsigned-byte 8))
(let ((v (make-array 3 :element-type 'octet :initial-contents '(0 128 255))))
  (values (array-element-type v)
          (typep v '(and vector (not string) (not (vector t))))
          (subtypep (array-element-type v) 'integer)))
;; Required CTK specialization yields (UNSIGNED-BYTE 8), T, T
```

`input.lisp` in the pinned Flexi distribution selects a binary read for a vector outside both the string and general vector types. Its alternative checks an explicitly binary stream. `output.lisp` selects a binary write if the array element type is provably a subtype of INTEGER. These are independent predicates. Fixing only READ-SEQUENCE would leave output wrong.

## Supported domain

CTK already supports finite arrays within the published rank and dimension limits. Those limits are unchanged. This addition supplies a specialized array element type `(unsigned-byte 8)`. Its domain is exactly the integers from zero through 255. The upper bound is the largest magnitude expressible in eight unsigned bits. Character scalars, general vector elements, bits and arrays of empty element type retain their own representations.

Use the type relation already implemented in [types.ts](../../../../../../apps/common-lisp/src/world/types.ts) and [type-proof.ts](../../../../../../apps/common-lisp/src/world/type-proof.ts). It expands DEFTYPE aliases and normalizes numeric intervals and finite members. A proof that the requested type is a subset of a storage type allows that upgrade. Choose the most specific supported type. An array requested as `(unsigned-byte 1)` stays BIT. A declaration such as `(member 0 2)` can use unsigned octet storage. A range that includes negative numbers or the value 256 does not fit an unsigned octet.

The contract applies to ordinary and adjustable arrays, displaced views, rank zero, non-vector ranks, fill pointers, sequence constructors, array accessors, text and binary stream clients, compiled constants and image restoration. Lisp can observe the resulting type through ARRAY-ELEMENT-TYPE, UPGRADED-ARRAY-ELEMENT-TYPE, TYPE-OF, TYPEP and SUBTYPEP. An octet vector is a VECTOR and may be a SIMPLE-ARRAY. A SIMPLE-VECTOR stores T, so SVREF retains its existing domain.

## Data path

```text
Lisp type specifier or DEFTYPE
    │
    ▼
Types.arrayElement ── normalized inclusion proof ──► OCTET
    │                                                │
    ▼                                                ▼
makeArray / make-sequence                     (unsigned-byte 8)
    │                                         public type specifier
    ├─ simple vector ───────────────────────┐
    └─ multidimensional / adjustable / view │
                  │                         │
          descriptor + target ──────────────┤
                                            ▼
                                    octet-vector leaf
                                    tagged values 0 .. 510, even
                                     │                 │
                                  READ/WRITE        persist values
                                     │                 │
                              Gray stream method    checked bytes
```

[Heap](../../../../../../apps/common-lisp/src/world/heap.ts) represents a small integer `n` by an even word `n << 1`. A single octet therefore occupies one word. The leaf contains no references. The collector can skip its payload during tracing. The descriptor continues to point to its immediate owner. A displaced view sees the owner's replacement storage after ADJUST-ARRAY. The actual backing array never escapes through ARRAY-DISPLACEMENT on an undisplaced owner.

```text
upgrade(spec, environment):
    actual = parse_and_expand(spec, environment)
    for element in NIL, BIT, CHARACTER, OCTET:
        if proved_subset(actual, specifier(element)):
            return element
    return T

store(owner, index, word):
    check that word fits the upgraded element type
    resolve the current backing leaf and displacement
    write the typed leaf through Heap.set
```

The public type specifier for OCTET is a newly allocated Lisp list. The internal spelling OCTET must never introduce a CL:OCTET symbol or override a library DEFTYPE. Retain the dimension list across allocation of the compound specifier in TYPE-OF. The heap allocator can collect at every allocation.

## Decisions

| Question | Chosen implementation | Simpler alternative and its limitation |
| --- | --- | --- |
| Where is the binary decision made? | Keep it in the original library. Both type predicates work for every caller. | Forcing all Flexi streams into octet mode would lose text reads into unrelated sequences. |
| How is a byte stored? | Add an `octet-vector` leaf and one element tag to the existing descriptor grammar. The heap enforces its integer range directly. | Marking an ordinary T vector with a byte descriptor leaves writable general storage underneath and permits invalid elements through an alias. |
| Why use one word? | Existing indexed access, compaction, allocation budgets and same-kind copying operate on words. | Packed bytes save space but would require a new physical indexing and mutation implementation. There is no measurement here justifying that extra representation. |
| What travels across worlds? | An octet leaf carries the vector of integer values. Descriptors and graph edges preserve aliases through the existing reference machinery. | Treating octets as generic slot references inflates the reference graph and makes validation depend on unrelated initializer results. |
| How are previous payloads handled? | Revise the runtime marker in the compiled-file envelope and the image format. Each parser accepts the one current schema. | Old untyped vectors carry no evidence that they were requested as octets. Guessing from current element values would change the type of legitimate general vectors. |

## Implementation order

1. Reproduce the fault using `cl/octet-probe`. Observe the two exact predicates and the invalid write before editing the runtime.
2. Extend [arrays.ts](../../../../../../apps/common-lisp/src/world/arrays.ts), the Heap and Types together. Use the existing row-major access and overlap-safe copy operations. Preserve simple and displaced shape tests. Add the element to the explicit [structure](../../../../../../apps/common-lisp/src/world/structures.ts) shape grammar.
3. Route ordinary output through [printer.ts](../../../../../../apps/common-lisp/src/world/printer.ts). The usual vector notation shows values. Under PRINT-READABLY signal the existing unreadable-array diagnostic when reading the printed form back would give a different element type.
4. Use one checked byte-list representation shared by [unit-wire.ts](../../../../../../apps/common-lisp/src/world/unit-wire.ts) and [image-arena.ts](../../../../../../apps/common-lisp/src/world/image-arena.ts). Validate each byte before constructing a leaf. A malformed value reports an invalid octet. Validate all descriptors against their backing element type and extent before they can be observed.
5. Keep the outer CTK-FASL/1 framing, update the inner runtime revision to `ctk-cl-core/2`, and write `CTK-IMAGE/2`. Test obsolete revisions with valid checksums, well-formed current payloads containing an invalid byte, and descriptors with incompatible backing leaves. Recompile previous disk artifacts. An image needs regeneration from source under the current runtime.
6. Rerun the isolated probe. Exercise both checks modes through the ticket gate. Load fresh CTK files on the other architecture using the VM and native backend. The subsequent Flexi sequence suite must run on the untouched pinned library.

## Review cases

- A vector containing 0 and 255 accepts both values. Assignments of −1 and 256 reach the existing TYPE-ERROR path with the compound expected type.
- A displaced vector and its owner survive extension and compaction with the same relative offset. Sequence copies preserve the specialization. A general vector with identical contents remains a general vector.
- A fresh compiled-file load and an image restore preserve the original element type, inactive storage and shared mutation. Validation rejects malformed octets before running the first load initializer.
- The two Flexi type predicates hold for an octet buffer. The test using a general vector and character stream must still choose text.
- The existing ABI reads arrayInfo and rowMajorRef. The same accessors expose the new specialization to the checked foreign-call code.

## Loading compiled data through a borrowed octet stream

The first LOAD implementation recognized binary input only when a stream had a direct file handle. A CLOS stream that read the same bytes from a vector went to the character reader. This distinction matters to user code that transports a compiled artifact in memory, splits the data across streams or counts calls while loading. The input contract is one complete, finite CTK-FASL with no surrounding data after the current stream position, on an open input stream with a declared unsigned octet element type. A borrowed stream stays open. The stream can implement `CTK.GRAY:STREAM-READ-BYTE` and inherit the default sequence method, or specialize `CTK.GRAY:STREAM-READ-SEQUENCE` for block transfers. A compound stream can concatenate octet sources.

Character input retains the incremental source reader and its early exit behavior. The binary operation first gathers and validates the entire artifact, then evaluates the existing ordered load actions. An ordinary file stream retains its file pathname and truename. An in-memory stream contributes NIL for both dynamic variables. Passing a stream that has no file handle does not require installing a file provider.

```text
LOAD
  │
  ├─ character stream ──► source reader, one top-level form at a time
  │
  ├─ open octet file ──► existing bounded provider read ──────┐
  │                                                          │
  └─ Gray or composed octet stream ──► CL:READ-SEQUENCE ─────┤
                                                              ▼
                                           CompiledFile.decode(bytes)
                                                              │
                                            checked, relocated Core
                                                              ▼
                                                  session load actions
```

Use the element classifier from [types.ts](../../../../../../apps/common-lisp/src/world/types.ts), so a named DEFTYPE that denotes unsigned octets also works. Follow the current endpoint through [streams.ts](../../../../../../apps/common-lisp/src/world/streams.ts). The simplest alternative is reading individual bytes until EOF into a growing array. That delays rejection of a bogus length and bypasses a Gray method that implements efficient block reads. Instead, split out the existing envelope length check from [artifact.ts](../../../../../../apps/common-lisp/src/world/artifact.ts) and reuse it before allocating the payload. The ordinary [file loader](../../../../../../apps/common-lisp/src/world/file-loader.ts) still calls the same decoder after reading. The frame version, literal grammar, image format and kernel function inventory are unchanged.

```text
read the fixed prefix and length fields
check the format and total byte budget
allocate exactly the advertised byte array
while more bytes are needed
    ask READ-SEQUENCE for up to one block
    copy the returned unsigned octets
check EOF
decode the complete array and dispatch to the existing loader
```

One rooted scratch vector suffices. Set its length to the ceiling of the square root of the artifact byte limit. This balances the maximum number of temporary Lisp words and full-block callbacks. A short read can require additional calls. Count only the elements actually returned. Leave Lisp calls outside the host error translator so that an enclosing CATCH can receive a THROW from the stream. Decode errors on a borrowed stream use the existing stream condition. An oversized declaration is recognized from the header before requesting the body.

Test this path with a real compiled definition and an instance whose slot captures the remaining bytes. Check open state, exhaustion, dynamic pathname bindings, short reads, concatenation, a damaged checksum and a non-local exit from the method. See [compile-file.test.ts](../../../../../../apps/common-lisp/test/compile-file.test.ts) and [artifact.test.ts](../../../../../../apps/common-lisp/test/artifact.test.ts).

### An end-to-end Flexi caller

[The upstream exercise](../scripts/12-gray-systems.mjs) uses the ASDF-loaded Flexi test system to obtain octets. After creating `/cache/borrowed.lisp` with a form that defines `*from-bytes*` as `(list *load-pathname* *load-truename* 42)`, run the following expression.

```lisp
(let* ((file (compile-file "/cache/borrowed.lisp"))
       (data (flexi-streams-test::file-as-octet-vector file))
       (stream (flex:make-in-memory-input-stream data)))
  (values (load stream)
          *from-bytes*
          (open-stream-p stream)
          (read-byte stream nil :eof)))
```

The [recorded run](../sources/14-extended-flexi.txt) returned `T`, `(NIL NIL 42)`, `T` and `:EOF` in both checks modes. The path was used to compile and collect the bytes. The loader receives a new in-memory object with no file identity. Its method receives a specialized octet vector through the Gray protocol.

### Resuming an octet stream from a saved image

A CLOS instance can own a queue of compiled data without retaining a host stream. In [the process probe](../scripts/14-image-feed.mjs), a Lisp program compiles a definition, reads the resulting file into its own unsigned octet array, and stores that array and its current index in a Gray input object. A one-byte marker comes before the file. Reading the marker sets the index to one. Both files are closed and the provider is removed before saving the world.

```text
process A    memory file provider ──► specialized vector and cursor
             close files, detach provider, collect, save image, close session
                                      │
              ┌───────────────────────┴─────────────────────────┐
process B     restore with VM                          process C restore with native backend
              assert cursor = 1                                  assert cursor = 1
              LOAD the remaining octets                          LOAD the remaining octets
              assert value, open state and EOF                   assert value, open state and EOF
```

The [local result](../sources/14-image-log.txt) and the [x64](../sources/14-image-x64.txt) and [ARM64](../sources/14-image-arm64.txt) job logs confirm both cold processes read the same Lisp state in both checks modes. Each observed the original `(UNSIGNED-BYTE 8)` specialization, index 1 and an initially unbound answer. Loading initialized the answer to `(NIL NIL 42)`, kept the Gray object open and exhausted the remaining data. Neither child process was configured with a file provider.

## Testing the full Flexi input set

The upstream `RUN-ALL-TESTS` calls nine groups. [The corpus log](../sources/13-corpus-log.txt) records the individual results of the in-memory, column, peek-byte, external-format, error-handling, sequence, unread-character and string groups. Separating the ninth group matters because its work grows quadratically with the number of encodings of each text.

For a text family with `n` variants, `CREATE-TEST-COMBINATIONS` generates `n × n` ordered source and destination pairs. The two copying functions use line operations and sequence operations respectively. The two input directions are INPUT and IO. The output directions are OUTPUT and IO. The comparison reads every output as binary data, checks its file length and compares each byte against the pinned target. Comparing strings alone would discard evidence of a wrong octet order or a substituted line ending.

| Text family | Variants | Ordered pairs | Comparisons |
| --- | ---: | ---: | ---: |
| Kafka | 9 | 81 | 648 |
| Tilton | 6 | 36 | 288 |
| Mac characters | 6 | 36 | 288 |
| Hebrew | 6 | 36 | 288 |
| Russian | 6 | 36 | 288 |
| XJT | 3 | 9 | 72 |
| Unicode demo | 15 | 225 | 1,800 |
| Total | **51** | **459** | **3,672** |

### Measuring the cost before scheduling all pairs

The [sample runner](../scripts/13-transcodes.mjs) uses the order of variants from the library. Each source at index `i` is paired with destination `(i + 4) mod n`. This permutation visits every destination exactly once. An encoding group contains three successive line endings. Shifting four positions changes the ending and moves to a different encoding or byte order where possible. A plain pass that copies each file to its own encoding would skip these conversions.

On the [quiet host run](../sources/cl17-13-flexi.jsonl), one setup took 37.37 seconds. The 51 measured line-based copies took 126.15 seconds and the 51 bulk copies took 34.18 seconds, including byte comparison. These measurements cover the full operation. They cannot isolate method dispatch, transcoding or filesystem cost. The [projection script](../scripts/13-project.mjs) multiplies each observation by `4n`, the number of destination and direction choices for the given source and strategy. The resulting [projection](../sources/13-estimate.txt) was 133.14 core-minutes of copies before setup. This is an estimate of work on the timing host. The total elapsed time of a Gate request also depends on queuing, parallel execution and competing work.

### Checking every row

Running the whole group in one job is the simplest choice. The Unicode family alone accounts for 107.26 of the projected core-minutes. To let the scheduler assign the work separately, six jobs each bind `*TEST-FILES*` to one entire family. Five further jobs keep the Unicode target set intact and select rows by input encoding and byte order. Each of those jobs is responsible for three input endings and all fifteen destinations.

```text
all Unicode pairs: 15 sources × 15 destinations
   input subset                 retained destination columns
   UTF-8             3    ───►  15
   UTF-16 LE         3    ───►  15
   UTF-16 BE         3    ───►  15
   UTF-32 LE         3    ───►  15
   UTF-32 BE         3    ───►  15
   total                   225 pairs × 8 comparisons = 1,800
```

Only the Unicode jobs install a temporary source-row filter around the original `CREATE-TEST-COMBINATIONS` in a private Lisp world. UNWIND-PROTECT restores the binding. Restricting the encoding list before enumeration would also restrict outputs and lose cross-encoding cases. Each job runs the upstream `COMPARE-FILES` and checks its Boolean return, counts a progress dot for each comparison and records its selection. The Flexi sources are unchanged. The single-row XJT pilot is separate from the production counts.

The jobs are defined in [62-gray.ts](../gate/62-gray.ts). The local input for `cl/flexi-coverage` is the set of `sources/13-files-*.txt` logs. A new run needs fresh complete logs for every group. The [coverage checker](../scripts/13-coverage.mjs) recomputes the source inventory from the pinned directory, rejects overlapping selections and checks the observed answer counts for each group. [The intentional incomplete run](../sources/13-coverage-before-log.txt) shows the missing filenames when only three groups are available. The [diary](../log/03-portable-units-and-nested-file-loading-diary.md) records the Gate commands and host requests.

### Recorded coverage and its scope

The [complete audit](../sources/13-coverage-log.txt) matched **11 production jobs, 51 distinct inputs, 459 ordered pairs and 3,672 successful byte comparisons**. It ran separately after the underlying jobs. The [GBK](../sources/13-xjt.txt) and [Mac and Russian](../sources/13-small.txt) jobs ran on the local Gate executor. The [Kafka, Tilton and Hebrew](../sources/13-medium.txt) and [five Unicode](../sources/13-unicode.txt) groups ran on uu through the normal correctness queue. Each per-job log contains the actual upstream progress report. The logs in this directory include different development commits, whose Gate tree identifiers are recorded in each verdict. The nine upstream groups were run separately. The eight non-comparison groups and the full comparison matrix ran in ordinary checks-off mode. The shorter [Flexi smoke suite](../sources/14-extended-flexi.txt) also ran in checks-on mode and exercises the subsequent generic LOAD extension.

### Audit a second candidate without changing the original logs

`13-coverage.mjs` takes two directories. The first contains the pinned `flexi-streams/test` inputs. The second contains exactly the eleven `13-files-*.txt` reports of the candidate being assessed. It may be an absolute path or a path relative to the Gate job's working directory. Each report contains one terminal family record and one progress dot for every original comparison. Keep the pilot and other logs under different names. The checker still compares source sets and progress with the pinned files. It does not infer candidate identity from the terminal summaries. Retain the Gate tree identifier and verdict alongside the reports.

```text
node <ticket>/scripts/13-coverage.mjs <pinned-system-tree> <candidate-sources>
```

The [historical suite](../gate/62-gray.ts) passes this ticket's `sources` directory explicitly. A new Gate suite passes its own evidence directory and declares those files in `inputs.paths`. Replacing the original eleven logs would make a later review of their development trees impossible. Reading both directories together would double-count the same sources.

## Later

- Investigate packed byte storage only after measuring actual allocation or cache costs.
- Add additional numeric storage classes when a concrete client needs their exact element domains.
