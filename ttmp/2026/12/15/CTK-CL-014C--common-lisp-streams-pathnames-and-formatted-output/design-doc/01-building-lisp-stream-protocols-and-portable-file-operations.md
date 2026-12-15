---
Title: Building Lisp stream protocols and portable file operations
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-files.ts
      Note: Rooted Linux provider
    - Path: repo://apps/common-lisp/src/world/arrays.ts
      Note: Mutable displaced storage
    - Path: repo://apps/common-lisp/src/world/conditions.ts
      Note: Prompt and restart boundary
    - Path: repo://apps/common-lisp/src/world/format-plan.ts
      Note: Standalone toolkit graph
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Tracing and weak handles
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Dynamic bindings and callback transfers
    - Path: repo://apps/common-lisp/src/world/output.ts
      Note: Report capture and old output stream registration
    - Path: repo://apps/common-lisp/src/world/printer.ts
      Note: Graph labels and readable output
    - Path: repo://apps/common-lisp/src/world/reader.ts
      Note: Character cursor and recursive reading
    - Path: repo://apps/common-lisp/src/world/readtables.ts
      Note: Heap lifetime of copied syntax tables
    - Path: repo://apps/common-lisp/src/world/sequences.ts
      Note: Sequence views and active ranges
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Resource ownership and entry points
    - Path: repo://apps/common-lisp/src/world/stream-file.ts
      Note: Byte cursor contract
    - Path: repo://apps/common-lisp/src/world/streams.ts
      Note: Stream operations and cleanup
    - Path: repo://packages/run/src/run/wasi-host.ts
      Note: Shared memory filesystem
    - Path: repo://ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/reference/01-reviewing-input-and-output-conformance-and-reader-measurements.md
      Note: Conformance ledger and timings
    - Path: repo://ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/01-probe.mjs
      Note: Initial binding, stream and host capability checks
    - Path: repo://ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/05-replay.sh
      Note: Reproduce r7130
ExternalSources: []
Summary: Design stream identity, dynamic I/O, pathnames, resource cleanup and FORMAT for a running Lisp session.
LastUpdated: 2026-12-15T10:04:36.26323518-05:00
WhatFor: Prepare a reviewed design for the Common Lisp implementation roadmap.
WhenToUse: Before starting implementation, recheck the proposed interfaces against the preceding tickets.
---

# Building Lisp stream protocols and portable file operations

A stream is a Lisp object with state and a set of operations on successive elements. A character stream transfers characters. A binary stream transfers integers of its declared element type. A pathname describes a file independently of whether a stream for that file is open. The distinction matters when a function receives a stream from its caller, writes a report and returns. The caller can continue to use that object.

The following is an acceptance example for this ticket. Read it from the inside out.

```lisp
(with-input-from-string (in "α
β")
  (with-output-to-string (out)
    (let ((*standard-output* out))
      (multiple-value-bind (line partial) (read-line in)
        (format t "~A=~S~%" line partial))
      (multiple-value-bind (line partial) (read-line in)
        (format t "~A=~S" line partial)))))
;; => a string containing α=NIL, a newline, then β=T
```

READ-LINE returns a **packet**, the machine's ordered sequence of Lisp values. For the first call the packet is the string α and NIL because READ-LINE consumed a newline. The next line ends at end of file, so the packet contains β and T. FORMAT with destination T finds the current dynamic binding of `*STANDARD-OUTPUT*`. In the control string, ~A writes the line without string quotes, ~S prints the flag with Lisp syntax and ~% emits a newline. The enclosing macro extracts the accumulated characters before closing OUT. The complete example uses no filesystem. It exercises almost every interface a file-backed implementation will need.

## Scope and operating assumptions

This is an initial design against `ca43b40`. Proposed TypeScript names below are internal unless shown as Session methods. Recheck them after CL-013 and CL-014 through CL-014B. The target is synchronous Lisp execution in a single session, with nested callbacks, multiple values and nonlocal exits. A nonlocal exit transfers control out of the current body, for example by THROW.

- Cover the [standard stream families](https://www.lispworks.com/documentation/HyperSpec/Body/21_a.htm), character and integer input/output, buffered positioning, stream predicates, composite constructors, dynamic streams, string and resource macros. Connect READ, printing and [formatted output](https://www.lispworks.com/documentation/HyperSpec/Body/22_c.htm) including user callbacks and pretty-printing.
- Use Unicode scalar characters. Specify UTF-8 with LF as the first external character encoding. Model binary widths, signedness and byte order explicitly. For finite integer ranges choose the smallest whole number of octets that represents the range, using unsigned elements for nonnegative ranges and two’s complement where negatives are admitted. Use big-endian order for this proposed host. A request for (unsigned-byte 12) selects 16-bit elements, so 258 occupies octets 01 and 02. Check the provider’s supported widths and allocation limits before building buffers. Report the chosen element type. Do not silently truncate a Lisp bignum through host Number.
- Model physical and logical pathnames, including translation, directory wildcards and matching. The first physical host uses a rooted hierarchy, slash separators and unversioned files. Give Lisp code file access only through a supplied provider. A memory provider exercises the protocol deterministically. A host provider supplies real files inside an authorized location.
- CL-017 owns system discovery and persisted artifacts. CL-014C must implement the file operations those features will consume. It cannot assume access to a process working directory, terminal or home directory.

## What exists and what changes

Start in `apps/common-lisp/src/world/`. A Word is the bigint representation of a Lisp value. A heap handle is a Word identifying an allocated object. Collection can move the underlying fields. A JavaScript reference to a Word alone does not keep its target alive.

| Present interface at the inspected revision | Use in this ticket |
|---|---|
| `heap.ts`, `Heap.roots`, `scope`, `allocate` | Trace references between streams, backing arrays and retained callback functions. Protect temporary words across allocation. |
| `machine.ts`, `Machine.value`, `assign`, `install`, `call` | Resolve special variables on the active call stack and call Lisp code inside the evaluator. |
| `reader.ts`, `Reader.peek/take/read/next/close` | Preserve the existing parser and label table. Replace direct string operations with a character cursor. |
| `readtable.ts`, `Readtable.macro/dispatch` | Add invocation of Lisp reader functions with a stream, a character and, when applicable, a dispatch argument. |
| `printer.ts`, `Printer.print` and graph traversal | Preserve symbol escaping, shared-tail and circle handling while changing the destination of emitted text. |
| `session.ts`, `Session.read/close` and `repl.ts`, `Repl.submit` | Start each source form with the current dynamic reader configuration. Give the session responsibility for outstanding host resources. |

The current Reader takes a complete host string and the Printer returns one. Reading a whole file before parsing looks simpler. It would require end of input before running the first reader macro on an interactive stream. A small cursor used by both entry points removes that constraint. A static count found seven lines referring directly to `this.text` in `reader.ts` at this revision. Changing peek and take alone would leave token slices and comment scanning dependent on a whole string.

### One owner for each kind of state

CL-013 is expected to provide an output string stream, partial FORMAT and a nominal type service, `world.types`. Nominal here means a Lisp record has a type identified by a registered name and a parent relation. Extend those records and the existing directive parser in place. A separate debugger formatter would create two definitions for a condition report.

```text
Lisp READ-LINE / WRITE-CHAR / FORMAT / printer
                   |
       resolve the stream designator
                   |
      stream Word, classified by world.types
          /              |               \
 string + cursor      composite       file + codec
 (array view)       child Word(s)    resource identity
                         |               |
               same operations      session file provider
```

A designator is the argument identifying a stream. Where the operator accepts a standard input or output designator, NIL selects the appropriate standard stream and T selects terminal I/O. FORMAT has its own destination rules. Resolve those before entering the shared write operation.

Place the Lisp-visible state in traced records. Store host file descriptors, decoder state and buffered bytes in a session-owned resource table. Key that table by stable stream identity and keep Lisp references in traced fields. A host map of every stream and all its children would retain every unreferenced scratch string. Add a release path for unreachable external streams using the heap's weak-reference or post-collection facilities, after collection, outside the collector. Explicit CLOSE, cleanup forms and Session.close own deterministic cleanup. Collection is a fallback.

Proposed internal contracts use a discriminated result for input. A no-hang operation can report temporary unavailability distinctly from end of file. An ordinary blocking call either delivers an element or reaches end of file under the provider contract.

```ts
type Input = { kind: 'element', value: Word } | { kind: 'eof' } | { kind: 'waiting' }

interface Streams {
  read(stream: Word, wait: boolean): Input
  unread(stream: Word, character: Word): void
  write(stream: Word, element: Word): void
  close(stream: Word, abort: boolean): void
}
```

Use one dispatch by actual stream kind. Synonym streams resolve their symbol's current value at each operation. A broadcast stream sends output to each constituent in order. Concatenation advances past exhausted inputs. A two-way stream selects a constituent by operation. Echo streams copy newly read elements to their output and avoid echoing a replayed character a second time. Closing a composite releases its own state and leaves its components under their original ownership. Track active forwarding edges during a call to detect synonym cycles. The same component may appear in two independent branches.

Let the output target own buffers and the logical line position. FORCE-OUTPUT requests delivery, FINISH-OUTPUT waits for completion, and CLEAR-OUTPUT attempts to discard pending output. A synchronous unbuffered provider can satisfy both delivery operations immediately. Before asking the user to select a restart, the CL-013 debugger writes its prompt to the current `*DEBUG-IO*` and finishes output on that stream. A restart is a recovery action available while the interrupted computation is suspended. Its interactive function can read arguments from the same two-way stream while the original dynamic bindings remain in scope. Route batch mode through CL-013's existing selection policy without demanding a terminal.

### A trace through character input

For the opening example a string input stream owns a reference to the source string and a bounded interval of character indices. It begins at index zero. Its first read advances to one, and its second consumes the newline at index one. The second line starts at two. End of input after β gives the missing-newline flag. A third `(read-line in nil :done)` returns :DONE and T.

```text
read_line(in, eof_error, eof_value):
    line = empty character buffer
    repeat:
        item = streams.read(in, wait = true)
        if item is end:
            if line has elements: return string(line), T
            if eof_error: signal END-OF-FILE with in
            return eof_value, T
        if item is newline: return string(line), NIL
        append item to line
```

Confirm this boundary against [READ-LINE](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_lin.htm). Unread and peek share one lookahead state. LISTEN and READ-CHAR-NO-HANG consult that state before asking the host. EOF during construction of a required reader object goes through the reader's condition protocol. End of input between complete objects uses the caller's EOF options.

CL-014A proposes `sequenceLength`, `rowMajorRef`, `rowMajorSet` and `arrayInfo` over direct and displaced storage. A displaced array shares its elements with another array at a specified offset. A fill pointer selects the active sequence prefix. Stream state retains the logical string Word. Re-resolve access through these helpers so a storage adjustment cannot invalidate a cached address. Use the active sequence length when selecting bounds for [READ-SEQUENCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_seq.htm) and [WRITE-SEQUENCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_wr_seq.htm). The former returns the first index that was not updated. The latter returns the original sequence. Lists need one forward traversal through cons cells.

Distinguish three units with the string `"😀 X"`. After the emoji, the character index is 1, the host UTF-16 offset is 2 and a UTF-8 cursor has consumed 4 octets. Preserve the compiler's current UTF-16 source ranges, report Lisp string positions in character units and let a file position denote a seekable external location. A decoder that prefetches a buffer must subtract unread bytes or retain the logical position separately. A successful seek clears lookahead and reinitializes decoding. [FILE-POSITION](https://www.lispworks.com/documentation/HyperSpec/Body/f_file_p.htm) permits a stream to lack positioning support.

### Reader and printer integration

Extract a cursor with peek, consume and a logical source offset. Accumulate the raw token incrementally where the old code sliced the string. Dispatch digits and the initial colon test need the same treatment. Keep a top-level reader frame for graph labels and temporary roots. A recursive read from a reader macro shares that frame. An independent top-level read gets its own frame. Preserve the distinction between [READ and READ-PRESERVING-WHITESPACE](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_rd.htm) and return a second character index for [READ-FROM-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_fro.htm). A callback returning zero values contributes no object.

Read dynamic `*READTABLE*`, `*READ-BASE*`, `*READ-DEFAULT-FLOAT-FORMAT*`, `*READ-SUPPRESS*`, `*READ-EVAL*` and `*PACKAGE*` from the current machine. Reuse CL-014's numeric reader and CL-014B package identities. Keep read-time evaluation behind both the reader variable and the host's authority to execute input. Do not re-enter public Session.evaluate during a callback. Use the existing internal evaluator under the active dynamic context.

Factor the printer into object rendering and an emission target. The existing traversal can write text to a string stream or to the caller's stream. Carry one label table across recursive printing, and implement the dynamic controls for escaping, readable syntax, packages, base, radix, case, level, length, arrays, gensyms and circularity. A requested readable representation that cannot be reconstructed signals PRINT-NOT-READABLE. Add a generic print hook for CL-015. Keep debugger fallback rendering independent of user-defined printers so a failing printer can itself be diagnosed.

## Pathnames and filesystem authority

A pathname has host, device, directory, name, type and version components. Preserve the distinction between a missing component and an explicit unspecific or wildcard component. Directory components describe absolute or relative origin plus individual segments. Store parsed pathnames as immutable Lisp data. Namestring parsing and rendering are pure operations. They cannot establish whether a file exists.

Follow [pathname concepts](https://www.lispworks.com/documentation/HyperSpec/Body/19_a.htm) and [MERGE-PATHNAMES](https://www.lispworks.com/documentation/HyperSpec/Body/f_merge_.htm). With physical defaults `/work/run/report.txt`, merging `part.csv` takes the directory from the defaults and the name and type from the argument. Translate a logical pathname through the world's ordered translation rules before selecting a physical provider. Implement PATHNAME-MATCH-P, TRANSLATE-PATHNAME, ENOUGH-NAMESTRING, PARSE-NAMESTRING and wildcard enumeration over components. PROBE-FILE, DIRECTORY and TRUENAME consult the provider only after translation and merging.

The provider receives paths relative to its authorized root and implements open, stat, canonicalization, enumeration, rename, directory creation and deletion. Do not grant ambient filesystem access by parsing a namestring. Reject paths outside the provider's authority when resolving a physical operation. Path prefix checks alone miss symbolic links and races. Use a platform implementation with root-relative resolution enforced at the actual operation, or a provider isolated by the host. The deployment interface must state its link policy. Require the same authority checks on rename destinations and directory enumeration. Keep platform imports out of the compiler graph.

A proposed caller configures a session explicitly. Existing programs that operate only on strings need no file provider. These examples describe a future API.

```ts
const session = new Session()
session.evaluate('(format nil "~D" 42)')
session.files(workspaceFiles)
session.evaluate('(with-open-file (s "part.csv") (read-line s))')
session.describe()  // report installed capabilities without opening a file
```

Implement [OPEN](https://www.lispworks.com/documentation/HyperSpec/Body/f_open.htm) as a policy calculation followed by one provider request. The direction, element type, external format, version, existing-file policy and missing-file policy are different decisions. A prior existence probe cannot guarantee a later exclusive creation.

| Request | Required distinction in the provider |
|---|---|
| Input or probe | Read access versus returning a closed stream for a successful probe. Recognize NIL when the selected policy declines to open. |
| Output and I/O | Append starts at end. Overwrite starts at the beginning and can preserve the existing suffix. Supersession writes a replacement. |
| Rename and rename-and-delete | Preserve the previous file under a different name or release that backup after a successful close. |
| Versioned request | Resolve :NEW-VERSION under the declared unversioned physical host policy. Document its mapping and compare only within that policy. |

Implement [WITH-OPEN-FILE](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_open.htm) as an expansion using UNWIND-PROTECT. Mark completion only after all body values have been produced. The cleanup can then request [CLOSE with abort](https://www.lispworks.com/documentation/HyperSpec/Body/f_close.htm) on a nonlocal exit. Keep the descriptor in an inaccessible fresh binding so mutation of user code cannot redirect cleanup.

```lisp
(let ((resource (open pathname ...)) (abortp t))
  (unwind-protect
       (multiple-value-prog1
           (let ((user-stream resource)) declarations... body...)
         (setq abortp nil))
    (when resource (close resource :abort abortp))))
```

For replacement output, use provider-controlled temporary files and finalize on normal close. Abort discards staged output. In-place modifications require provider-specific treatment. Do not describe every close as an atomic rollback. A CL-013 handler must see FILE-ERROR with pathname context or STREAM-ERROR with stream context while applicable restarts are still active. If cleanup initiates a different transfer, the machine's existing unwind protocol decides the destination.

## Formatting is a program over an argument cursor

[FORMAT](https://www.lispworks.com/documentation/HyperSpec/Body/f_format.htm) interprets a control string or invokes a function. Destination NIL builds and returns a new string. T writes to standard output. A stream receives characters directly. A string with a fill pointer receives appended characters. Successful output to these latter destinations returns NIL. With no supplied buffer, WITH-OUTPUT-TO-STRING extracts a fresh string via [GET-OUTPUT-STREAM-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/f_get_ou.htm), which drains the stream. With an explicit fill-pointer string it appends to that string and returns the body's values. WITH-INPUT-FROM-STRING assigns its optional index place after normal completion, using the first unread character position.

Compile the control string to a small structured representation. A flat scan is adequate for the earliest CL-013 reports. It would have to rescan delimiter nesting every time an iteration repeats. Preserve source offsets, omitted parameters, literal numbers, character parameters, V parameters, remaining-count parameters, modifiers and paired clause boundaries in the representation. A runtime cursor owns the argument list and its current index. Nested iterations can use child cursors. The output target owns column and line state.

```text
control  "~{~A~^, ~}"
plan     Iterate(body = [Aesthetic, EscapeIfEmpty, Text(", ")])
args     one list (red green)
result   "RED, GREEN"

execute(plan, args, out):
    for instruction in plan:
        parameters = resolve runtime parameters in source order
        if instruction is iteration:
            select list or remaining arguments using modifiers
            execute body with the specified iteration cursor
            catch only exits targeting this iteration
        else:
            consume the required arguments and emit to out
```

Cover literal escapes and whitespace, A/S/W, integer bases and radix, pluralization, character and float directives, tabs, argument motion, case conversion, conditionals, iteration, recursion, justification, logical blocks, conditional line breaks, indentation, escape and named user functions. Give nested escape directives a target derived from the containing iteration and modifiers. FORMATTER should compile the same plan and return the remaining arguments according to its function convention. Reuse numeric conversion from CL-014. For [pretty printing](https://www.lispworks.com/documentation/HyperSpec/Body/22_b.htm), buffer logical block events and choose breaks against the current margin. Printing twice to measure width would repeat user effects.

## Implementation order and acceptance evidence

1. Reinspect `world/types.ts` and the CL-013 condition reporter. Extend its string stream in place. Wire standard and debugger variables, STRING input/output, character operations and the string macros. Run the opening trace under forced collection and a dynamically rebound output.
2. Migrate the cursor and printer. Add cases to `apps/common-lisp/test/reader.test.ts` and new stream tests for recursive dispatch, circle labels, EOF after a partial token, UTF-16 spans and scalar indices. Compare READ followed by READ-CHAR on the same stream. Check that GET-OUTPUT-STREAM-STRING drains its accumulated output.
3. Add composite, binary and file protocols. Exercise empty components, synonym rebinding, echo unread, seek after decode lookahead, exact integer boundaries, explicit close, THROW in a body and cleanup initiated by a restart. Verify the result packet, emitted bytes and resource count together.
4. Implement pathname translation and provider tests with a disposable rooted fixture. Include symlink boundary cases, rename targets and failed exclusive creates. Keep a deterministic in-memory provider for operation traces and exercise the actual host implementation through Gate.
5. Complete formatting and pretty printing. Use a reviewed SBCL comparison for portable string, value and position results. Record implementation-defined formatting and filesystem choices separately. Inventory remaining failed or skipped ANSI stream, pathname, print and format cases. Schedule application tests and typechecking through Gate in both toolkit modes, then the reached checkpoint on both hosts.

A useful experiment compares the existing string reader with the cursor migration on the same source corpus. Measure allocations, maximum unread bytes, forms consumed, callback counts and elapsed time through the repository timing procedure. Include a very long first form followed by many small forms. Capture whether memory falls after that form is released. Preserve the same source ranges, object graph and effects even if the cursor costs more on tiny strings.


## Implementation review at a428eb0

Use this review for implementation. The opening sections state the language requirements and first design. The changes below resolve the earlier proposals against the code after CTK-CL-014B. That checkpoint ran 440 Common Lisp tests per mode on each host. The cumulative reference run matched 7,652 distinct registrations. Preserve both results while bringing new bodies into the runner.

### The input domain

The application evaluates trusted Common Lisp programs in a synchronous Session. A host supplies strings, optional character input and output functions, and optional filesystem authority. A standard stream can receive Unicode scalar values. Strings include displaced character vectors and fill-pointer vectors. Indexing is in Lisp characters. No code here assumes that a JavaScript string's length equals its number of Lisp characters. String streams operate on a selected active interval. Physical character files use UTF-8 with LF and preserve a leading byte order mark as a character. A character file position is an octet offset at a character boundary. A binary file position is an element index. Use exact integers and a whole number of big-endian bytes for finite signed or unsigned element ranges. A host can explicitly provide a block of characters, report no currently available data on a nonblocking request or report final end of input. An absent host input is an exhausted source.

A file provider authorizes a hierarchy of regular files and directories. The physical host is unversioned, case-sensitive and rooted. Logical pathnames use ordered translations. Without a provider, parsing and merging names still work. Do not discover a directory by inspecting process state. The host supplies a trusted, dedicated directory tree for the Linux provider. Treat the Lisp path as untrusted at this interface. The provider must enforce its root for both operands of a rename, all path components and wildcard traversal, even when a path originates in a previously created Lisp pathname. A hostile process capable of moving the root's mounted directories or reconfiguring the process is outside this host model. A deployment needing that isolation must supply the corresponding isolated provider or process.

A program can change dynamic bindings, call Lisp from an I/O function, invoke a restart, return multiple values and transfer control out of protected code. Session entry points are not reentrant. Nested operations call the active machine. Host reader callbacks remain available to users of `reader(world, text)`. File loading must restore the package and readtable selected by the caller. Do not implicitly enable read-time evaluation merely because the program can invoke EVAL.

### Reference probes before implementation

Gate tree `4ee57fdeac91860c` ran `scripts/01-probe.mjs`. It captured 19 SBCL packets and exercised the intended host primitives in a disposable directory. See `sources/01-sbcl.jsonl` and `sources/01-host.txt`. The character at the start of the second row below is outside the basic multilingual plane.

| Operation | Observation | Consequence |
|---|---|---|
| READ-LINE on two lines, only the first terminated, then explicit EOF value | `("α" NIL)`, `("β" T)`, `(:DONE T)` | A missing newline and an exhausted input are distinguishable from an empty terminated line. |
| Read the first character of `"😀 X"`, then PEEK-CHAR with T | position 1, character code 88, position 2 | Skip whitespace, retaining the X. The original UTF-16 offset after the emoji would be two. |
| READ versus READ-PRESERVING-WHITESPACE on `"12 a"` | next character code 97 versus 32 | The parser must distinguish a token separator from an unread delimiter. |
| READ-FROM-STRING on `"12  a"` | next index 3 versus 2 with preservation | The ordinary variant consumes one terminating whitespace character. |
| WITH-INPUT-FROM-STRING starting at 2 in `"XYab"` | code 97, final index 3 | The final index is relative to the original string. |
| WITH-OUTPUT-TO-STRING into a string with initial active contents `"x"` | body returns 2 and 3, buffer becomes `"xy"` | Both the fill pointer and the return packet matter. |
| Read, unread, reread, close an echo wrapper | output `"a"`, both children open | Replay is not a second incoming character. |
| Read two characters into the tail of a list | first untouched index 4, two replacements 88 and 89, next input 90 | Stop at the requested bound without consuming the following element. |
| A FORMATTER consuming two of three arguments | unused list (UNUSED), output `"OK2"` | A formatter's function convention differs from FORMAT's NIL return to a stream. |
| A user reader macro that recursively reads a number | `(:TAG 7)`, final index 2 | The callback and the outer parser must share a cursor. |

The host experiment imported `memFS` through the existing `@go-go-golems/ctk-run/wasi` entry. It round-tripped four bytes and exposed directory nodes. A fatal UTF-8 decoder rejected an invalid suffix. Node could open a child relative to an open directory descriptor through Linux procfs, transfer four octets by explicit position and reject an attempted symbolic link with O_NOFOLLOW. This is a capability probe. Separate tests must exercise the complete provider's boundary.

### The runtime services

All paths below are relative to `apps/common-lisp/src/world/`. A Session creates its Machine and MacroRuntime as before. Install Streams once for the session. Give the same object to the pathname operations, reader, printer, debugger and FORMAT. Keep the existing Conditions and Output entry points for report generation. The question for a new primitive is which object already owns its state.

| Owner | Concrete responsibility |
|---|---|
| `streams.ts` and its input, output and file operations | Resolve designators, build composite, string, host and file records, implement element and sequence operations, manage close and position, register the resource and string macros. |
| `pathnames.ts`, `files.ts` and the provider implementations | Parse and translate names, choose the OPEN policy, supply a positioned octet handle and perform file metadata and namespace operations. Expose pathname data for literal relocation and structural comparison. |
| `reader.ts`, `readtable.ts`, `readtables.ts` and `read.ts` | One parser for a text or stream cursor, dynamic syntax, Lisp reader macros, graph labels, READ operations, reader condition construction and the host read-evaluation capability. |
| `output.ts`, `printer.ts` and the formatting and pretty-printing modules | Object representation, print controls, FORMAT program construction and execution, user callbacks, logical blocks and line breaking. Use Streams for emission, current column and captures. |
| `session.ts` and `conditions.ts` | Install services, own host capabilities, restore dynamic context, connect query streams, close resources and preserve existing debugger behavior. |
| `types.ts`, `unit.ts`, `hashing.ts` and `equality.ts` | Extend the existing nominal type graph and the portable literal, equality and hash operations. A live file handle never appears in a unit. |

A second stream record system inside Output would complicate every formatting callback. Remove its private two-kind switch and its registration of the operations now owned by Streams. The alternative of a new debugger-only interface would require independent handling of synonyms, redirection and nonlocal exits.

```text
host Session
    ├── Machine with value, assign, call and withBinding
    ├── MacroRuntime with Syntax, splitBody and place expansion
    ├── Streams
    │      ├── heap record + attached state
    │      ├── string or input callback
    │      ├── child stream words
    │      └── octet handle from provider
    ├── Paths -------------------------------> FileSystem
    ├── Reading -----------------------------> Streams
    └── Conditions -> Output -> FORMAT ------> Streams
```

The compiler toolkit already supplies `Documented` and graph stages. Use a small structured format program with named operations and source ranges. A request to render that program acts on a real destination with arguments, column state and callable functions. Cache only the pure parsing work. Reusing a cached rendering would suppress effects. A small graph that lets an author inspect the plan is useful when its inputs and stages correspond to the real formatter. Avoid introducing an unrelated generic I/O pass framework into the toolkit.

### Contract used across the implementation

These interfaces describe the internal operations consumed by more than one subsystem. They are independent of the choice of tables or records inside the implementation. Word is the existing Lisp value type. A caller must keep a newly returned word live before performing another allocation. The normal Machine and Syntax call paths already obey this rule.

```ts
type Source = (wait: boolean) => string | null | undefined
type Sink = (text: string, channel: 'output' | 'error') => void

interface StreamOperations {
  input(designator?: Word): Word
  output(designator?: Word): Word
  isStream(x: Word): boolean
  inputString(string: Word, start?: number, end?: number): Word
  source(text: string): Word
  position(stream: Word): number | undefined
  peek(stream: Word): string | undefined
  take(stream: Word): string | undefined
  unread(stream: Word, char: string): void
  write(stream: Word, text: string): void
  fresh(stream: Word): boolean
  column(stream: Word): number
  capture(write: (stream: Word) => void): string
  appendString(string: Word): Word
  close(stream: Word, abort?: boolean): void
}
```

`Streams.input` and `output` perform the NIL and T designator resolution. Their callers pass the resolved word to the remaining methods. `peek` and `take` are blocking character operations. Only `take` consumes the next character. The host's synchronous `Source` can return a text chunk, undefined for EOF or null for a nonblocking call that cannot proceed. The sink already exists in CL-013. Its two channels remain separate. `capture` owns a fresh, protected output stream and returns its text. `appendString` creates an output stream that writes through to a Lisp fill-pointer string. The caller owns this stream. `source` creates a string input stream directly over host text. The raw text stays in host storage, avoiding a second complete arena copy just to invoke a reader macro.

```ts
interface ByteFile {
  read(at: number, target: Uint8Array): number
  write(at: number, bytes: Uint8Array): void
  size(): number
  finish(): void
  close(abort: boolean): void
}
type FileLayout = { element: Word, external: Word, bytes: number, signed: boolean }
type OpenFile = FileLayout & {
  path: Word, truename: Word, handle: ByteFile,
  input: boolean, output: boolean, append: boolean
}
```

The byte file reads at most the destination length. A zero count means EOF. Write transfers all supplied bytes. The host implementation must handle a partial system call internally. Positions are nonnegative safe integers within the host's seekable file domain. The provider owns any staged replacement. Streams owns the returned handle until close. `Streams.layout(element?, external?)` returns a layout with zero bytes for UTF-8 characters or the exact byte width of a binary element. `Streams.open(file)` produces a file stream. `Streams.file(stream)` returns the corresponding OpenFile or undefined. Retain pathname information for pathname accessors after close.

`Paths(world, machine, streams)` installs the file operations. `Paths.files(provider?)` selects the provider. `Session.files(provider)` delegates to it. Export the memory provider over the existing MemFS representation and a Linux provider in an explicit Node module. The memory adapter uses bytes for file contents, since `memFS.write` interprets a JavaScript string as single-byte data. A second in-memory hierarchy would duplicate the existing partial filesystem. Extend the shared package only if an operation also benefits the C or WASI consumer.

The pathname module exposes `parsePathname(w, source)`, `isPathname(w, word)`, `pathnameText(w, word)` and `pathnameKey(w, word, fold)`. Use the key consistently for equality and the corresponding hash input. Preserve component distinctions and logical hosts through literal capture and instantiation. The reader uses parsePathname for #P. The printer uses pathnameText for ordinary pathnames. Coordinate readable forms for noncanonical components with the parser.

`Reading(world, machine, streams)` installs the Lisp read procedures. `source(text, file)` returns a Reader with the current variable bindings and correct lifetime for the source. `readEval(enabled)` supplies host authorization in addition to the Lisp variable. Output adds the shared streams instance as its final constructor argument and keeps the `show`, `capture`, `format` and `warning` methods used by Conditions and Restarts. `Session.output` assigns the shared sink. Session retains the existing public reader and output behavior for simple programs while removing the old independent implementations.

### Implementation decisions and invariants

**Liveness and cleanup.** Allocate a stream record with its concrete type in slot zero. Store an owner-specific state object through the same `Heap.attach` mechanism used for readtables and symbols. Its edge visitor must enumerate all live Lisp words, including a string owner, the path, pending elements and the current children of a concatenation. Avoid permanent roots for a map of open streams. During the collector's retirement callback, remove the entry and enqueue any outstanding host close operation. Do not invoke Lisp or allocate into the arena from the collector. Drain abandoned resources on return to the host, at the next resource boundary and on Session.close. WITH-OPEN-FILE is the normal deterministic close path. Expose resource counts for tests. The table’s size is a useful check that aborted opens and caught transfers do not leave unreleased handles.

**Character consumption.** Keep the source-specific position separate from the reader's source span. A seekable file can read a complete UTF-8 scalar to determine a lookahead and retain its byte count. Consume the count only when the logical position advances. A nonseekable input needs a replay slot. Echo should write once when the character is actually read. A forwarded peek should not duplicate that write. A new hop in a synonym chain consults the current value of the symbol. A cycle through that chain must produce a Lisp stream error. A shared destination visited in two independent broadcast branches still receives both writes. A set of all streams visited during the entire operation would reject that legitimate case.

**Arrays and lists.** In CL-014A, `array-text.ts` supplied `stringLength` and `text`. CL-014B unified the predicate `isStringElement` for character strings and the NIL element type. Use the logical length when determining string bounds. Use `rowMajorRef` through the array owner's current layout for element access. Reuse `sequence` and `range` from `sequences.ts` for sequence operations, exposing these internal functions if necessary. Do not copy the array and proper-list traversal into an I/O module. CL-014A’s VECTOR-PUSH-EXTEND operation supplies a direct way to append to a fill-pointer string. Its active prefix and storage must remain observable through aliases.

**File policy.** A simple text snapshot can implement input and output on small files. That alternative cannot support a large positioned stream or allow reading the first form before the final byte arrives. Use byte operations with explicit positions. Character input validates the whole sequence for a Unicode scalar. Signed binary input decodes an unsigned magnitude first, then subtracts the modulus when the sign bit is set. Output validates the representable range before writing. For a requested twelve-bit unsigned element the actual storage type is sixteen-bit unsigned. A negative twelve-bit request interpreted as a signed type uses signed sixteen-bit elements. There is no reason to pass a sixty-four-bit value through a JavaScript Number.

**Host boundary.** The existing `packages/run/src/native/wasi-host.c` uses [openat2](https://man7.org/linux/man-pages/man2/openat2.2.html) for its native WASI program. The synchronous Lisp runtime has no WASI file descriptor in its host process. For a Linux Node provider, retain the opened parent directory while resolving each single child name. Use a directory descriptor, [the descriptor paths in procfs](https://man7.org/linux/man-pages/man5/proc_pid_fd.5.html), and [O_NOFOLLOW](https://man7.org/linux/man-pages/man2/open.2.html) on each child. The latter flag applies at the final component of each open. It is insufficient on the final filename of a multi-component user path. Reject separators, dot segments, embedded NUL and unsupported entries at the provider boundary. Check the opened file before a destructive write. Use exclusive creation for new files, and keep staging on the authorized parent. Do not follow links for enumeration, backup, rename or deletion. The first deployment assumes a trusted host-controlled hierarchy with ordinary directories and regular files, without untrusted mount or hard-link insertion. Protect the final component from symbolic links even under replacement. Tests operate on unique temporary trees and sentinel files created by the test itself.

**Condition propagation.** Existing definitions in `condition-classes.ts` include FILE-ERROR-PATHNAME, STREAM-ERROR-STREAM and PRINT-NOT-READABLE-OBJECT. READER-ERROR derives from PARSE-ERROR and STREAM-ERROR. Use `fault` and `typeFault` for Lisp failures. Keep a referenced word alive until the active machine has turned the data into a condition. A leaf should wrap its own host provider errors. A general catch around the user callback could swallow a transfer or turn a handler's own error into an unrelated I/O condition. The debugger's existing prompt callback remains an explicit host option. When fallback input uses the live debug stream, finish its prompt before a blocking read.

**The reader and its environment.** A readtable with a Lisp macro function has a heap edge to that function. The current `readtables.ts` supplies an empty edge list for the host-only case. Extend its visitor and the copy operation together. A copied definition must remain usable after collection of the original readtable. A callback can change variables while reading, supply zero values, share a graph label with a recursive READ or read from another stream. Keep a reader frame for the correct stream. Source spans count UTF-16 units so REPL suffix slicing and diagnostic positions remain valid. A READ-FROM-STRING index always counts Lisp characters. For READ-EVAL the existing EVAL entry in `expand.ts` constructs an occurrence and calls the internal evaluator. The variable and the host authority both apply. Skipping an object with READ-SUPPRESS must not trigger read-time evaluation.

**The printer and FORMAT.** Record program locations in a small format plan so an invalid directive can identify the control string position. The directive grammar is richer than a flat map from a following character to a function. Clause delimiters, parameter omission, nested format control, case conversion, iteration and escape all carry structure. Test the plan before interpreting it. Dynamic V parameters consume arguments before their directive. A user function must see its destination stream and modifier flags. Repeated measurements of width cannot invoke the same user function twice. For readable output of cycles, a graph traversal can identify shared objects before emission without calling arbitrary methods. Preserve `Output.capture` when a condition supplies a report function. Other than an explicitly requested capture, emit to the chosen destination as the program executes.

### Reproduction and acceptance matrix

The old registration inventory at CTK-CL-006 lists the following five chapters. Verified source means the original body has a matching source location. These numbers are input to a selection review. They are not test victories.

| Chapter | Registered | Verified original | Generated or unlocated | Literal still unverified |
|---|---:|---:|---:|---:|
| Streams | 803 | 546 | 256 | 1 |
| Pathnames | 214 | 214 | 0 | 0 |
| Files | 87 | 87 | 0 | 0 |
| Reader | 674 | 165 | 509 | 0 |
| Printer including FORMAT | 2,398 | 801 | 1,594 | 3 |
| Total | 4,176 | 1,813 | 2,359 | 4 |

Record the original body and required helpers before execution. Ordinary source cases can reuse `registry`, `observe` and the CL-004 review mode in the previous ticket. Generated cases need a separate statement of how to reconstruct the test and how to transport its arguments. Do not silently substitute a serialized result for the computation. Probe portable operations and compare the returned packets. For filesystem cases, create a unique fixture for each system and compare observable files as well as values. Never grant the reference expressions unrestricted access to the checkout. Unknown inputs from an external archive require review before they are admitted for execution.

Use the ticket's numbered Gate scripts, one link per focused run and scoped unlink. `gate/60-stream-reference.ts` contains the preimplementation probe. Further suites own the cursor, pathname, format and stream tests. The archive and experiment scripts live under `scripts/`. Cross-host regression uses the replay in CL-014B plus the new observations. Use `test --base a428eb0` while working and `checkpoint --base a428eb0` at the application milestone. The common correctness criteria are values, emitted characters and bytes, identities, resource lifetime, behavior after a transfer and compatibility of the compiler workbench. An alternative representation can change implementation details. Compare elapsed time on uu and retain the measured result even if one approach is slower.

A baseline test that selects only the new functions can miss a callback contract. That happened in CL-014B when an older test returning a constant SHORT-FLOAT supplied that symbol as the readtable. Rerun the condition, package, numeric, array, sequence, macro, REPL and file-loader tests on the integrated tree. Keep differential counts, nonportable choices, upstream-only outcomes and supplemental properties distinct.


## Implementation results and reading order

The integrated application uses one set of stream operations. For an executable introduction start with the example in `apps/common-lisp/README.md`, also checked in `scripts/06-streams.mjs`. It reads a supplementary Unicode character, observes its byte position, prints the remainder of the line and inspects a nested FORMAT plan. The following table gives a reading order for the implementation. Paths are relative to `apps/common-lisp/src/`.

| File | Entry point | Responsibility |
|---|---|---|
| `world/session.ts` | `input`, `output`, `files`, `source`, `readEval` | Host bindings and lifetime |
| `world/streams.ts` | `Streams.walk`, `receive`, `send`, `reap` | Live identity, direction, composition and deferred cleanup |
| `world/stream-ops.ts` | Lisp procedure registration | Check arguments and call the stream service |
| `world/stream-macros.ts` | `installStreamMacros` | Emit ordinary bindings and cleanup forms |
| `world/stream-file.ts` | `fileLayout`, `FileCursor` | Translate element positions to byte operations |
| `world/file-system.ts` | `FileSystem`, `memoryFiles` | Supply handles and directory operations for an explicit root |
| `node-files.ts` | `nodeFiles` | Linux implementation via the separate package entry point |
| `world/read.ts`, `world/reader.ts` | `Reader.read`, `Reader.macro` | Create the live input context and parse occurrences |
| `world/format-plan.ts` | `formatCompiler` | Build a toolkit graph from a control string |
| `world/format.ts` | `Formatter.emit` | Execute with fresh cursors, streams and dynamic bindings |
| `world/pretty-layout.ts` | `LayoutTape` | Record and resolve breaks, indentation, affixes and tabulation |

### Changes to the initial contracts

The public host input type is `InputSource`. The name `Source` already denotes a program in the other compiler front end. The poll result `null` means no character is available yet. The end marker `undefined` is final. Host text must arrive as nonempty sequences of complete scalars. A host that needs to provide byte fragments can supply a file handle instead. Partial reads are allowed there. A file layout uses a single character encoding, UTF-8, or a whole-octet binary element representation in big-endian order. The public `ByteFile` has `read(at, target)`, `write(at, bytes)`, `size()`, `finish()` and `close(abort)`. A provider can advertise the read buffer size of its descriptor. The host retains ownership of the provider after session shutdown.

The stream name in WITH-OPEN-FILE can be dynamically bound and the binding can be assigned. A macro saves the acquired value in a private variable and binds the user name inside it. One more variable records whether the body completed normally. This permits all value counts, including zero, and closes the object originally acquired. Equivalent pseudocode for the central case is

```lisp
(let ((resource (open path :direction :output :if-exists :supersede))
      (abort t))
  (unwind-protect
      (multiple-value-prog1
          (let ((out resource)) (write-string "record" out) (values 3 7))
        (setq abort nil))
    (when resource (close resource :abort abort))))
```

Closing a composite releases that stream. Its children are borrowed and may still have other owners. A file reference which dies during collection enqueues a handle for a later abort. The machine does not call host close code during a trace. `Session.describe().streams` reports the remaining open and pending counts. A second test observes that closing a retained file object leaves its pathname available.

### Evidence and residuals

Read [the I/O review](../reference/01-reviewing-input-and-output-conformance-and-reader-measurements.md) alongside the five chapter selections in `scripts/40-reviewed.tsv`. The 1,184 executed programs matched the original expected packets. There were 1,176 successful SBCL pairings on the review host and 1,160 entirely new pairs. The union reached 8,812. No upstream test bodies are redistributed. The selector retains a reason for each omitted case.

The 35 focused stream comparisons and 27 file comparisons check operating details separate from the registry. The file workload also compares bytes for two outputs. The 22 reader observations have one version-sensitive reference packet. SBCL on uu passes uppercase X to the reader function for `!23x` and the local version passes lowercase x. The implementation requires lower-case x in the latter position, with the case conversion limited to table lookup. [Macro Characters](https://www.lispworks.com/documentation/HyperSpec/Body/02_add.htm) describes the actual input character argument. [SET-DISPATCH-MACRO-CHARACTER](https://www.lispworks.com/documentation/HyperSpec/Body/f_set__1.htm) describes registration.

For FORMAT, 42 of 43 reference comparisons agreed as text. The remaining printed character read back with code point 127757. Of 323 decimal fields, 20 used an overflow representation, and all 303 numeric fields lay within half the requested last place. There were 42 numeric spelling differences. The nested-field follow-up exposed five disagreements in six cases and passed all six after scope and affix fixes. A column query immediately after a deferred conditional break still needs a broader layout study. The reader recognizes the shape of `#S`. The structure definition and constructor protocol belongs to CL-014D.

The session source and the direct string reader share scalar traversal. On the same 979 forms, changing the file buffer from one UTF-8 scalar's maximum width to the descriptor block reduced provider reads from 8,571 to 10. Elapsed medians fell from 28.965 ms to 17.204 ms. The two session cursor measurements overlap, so prefer the shared implementation for its single position rule. The review gives all sample ranges, checksum and commands.

Gate r7130 passed the 39-item historical and focused replay. The final checkpoint r7123 passed all 255 planned items. The Common Lisp application ran 504 tests with each setting of toolkit checks on x86-64 and AArch64. Workbench ran 56 in each mode on x86-64. The README example passed separately on tree `ca3d3ee9830fd9ef`.

## Later

- CL-015 connects user-defined PRINT-OBJECT methods to the printer hook.
- CL-017 integrates system loading, durable compilation outputs and platform search policies.
- Additional host encodings and asynchronous transports require their own provider contracts.
