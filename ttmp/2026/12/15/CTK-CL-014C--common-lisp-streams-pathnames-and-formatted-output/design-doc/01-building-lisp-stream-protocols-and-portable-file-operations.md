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
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Tracing and weak handles
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Dynamic bindings and callback transfers
    - Path: repo://apps/common-lisp/src/world/printer.ts
      Note: Graph labels and readable output
    - Path: repo://apps/common-lisp/src/world/reader.ts
      Note: Character cursor and recursive reading
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Resource ownership and entry points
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

### Recheck before implementation

Confirm the CL-013 reporter and debugger stream contract, active string access after CL-014A, package lookup after CL-014B, the provider's physical pathname policy and which binary widths the first host supports. Record the exact encoding, newline and seek conventions in the application guide. For the [output string macro](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_out_.htm) and [input string macro](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_in_f.htm), verify return values, optional index assignment and resource lifetime independently of FORMAT.

### Later

- CL-015 connects user-defined PRINT-OBJECT methods to the printer hook.
- CL-017 integrates system loading, durable compilation outputs and platform search policies.
- Additional host encodings and asynchronous transports require their own provider contracts.
