# Review notes: Chapter 3 (from review/02-03-newcomer.md: 0 high, 8 medium, 5 low, plus the progression section)

Every medium finding is fixed. Every low finding is fixed too, each with a line or two, except for the part of C3.11
that asks to rename the stepper's URL parameter; that part is declined below. The coordinator's edit in §3.11,
"Revocation (Chapter 10), taking back authority already given", stays as written.

## Medium findings

- **C3.1, the ELF paragraph is the chapter's entry cost.** Fix. §3.1 now says: when a program is started (the
  `execve` system call), the kernel copies the file's code and data into a fresh address space; if the file names a
  dynamic linker, the kernel starts that instead, and the dynamic linker loads the shared libraries (glossed), links
  them and jumps to the entry point. `PT_LOAD`, `PT_INTERP`, segments and the program header table move to the ELF line
  in Further reading. The two details that matter, lazy binding and unlinked system calls, stay.
- **C3.2, "Authority equals the import list" contradicts the preopens.** Fix. The slogan goes. §3.3 says the import
  list bounds which kinds of request a program can make, and that what each request can reach is set separately: by
  the shared tree (POSIX) or by the preopens (handles). One sentence ties this to Chapter 1's "authority is exactly
  the list of functions it was given": once those functions take names as arguments, the list bounds the kinds of
  request only. The same sentence replaces the slogan in the lead paragraph ("the bound on its authority"), in §3.10
  (the world is "§3.3's import list as a type") and in Key points.
- **C3.3, the reason for copying needs guest threads.** Fix. §3.4 now leads with the reason that holds in OS-1:
  whatever the kernel keeps after the call returns, such as an open file's path, must be a copy, because the guest
  runs again and can overwrite its memory. The shared-memory case comes second, with a pointer to Chapter 8, where
  two processes share memory. "Table of open files" becomes "the kernel's record of an open file", so the
  descriptor table is no longer used before it is defined.
- **C3.4, ambient authority depends on "who the program is", but OS-1 has no users.** Fix. A short paragraph before
  `snoop` says that each process runs for a user, and that in OS-1 this means only its home directory. A Unix kernel
  also records the user's identity and checks it on each `open` against the file's permission bits, which say, for
  example, that the owner may read and others may not. OS-1's POSIX personality checks nothing. The definition
  sentence then reads "who the program is (on Unix, the user it runs for)".
- **C3.5, WALI's "no copy" reason applies to OS-1 too.** Fix. The paragraph is rewritten. In WALI the kernel is Linux,
  outside the WebAssembly host. The host turns the guest's pointer into an address in its own process (after checking
  that the range lies in the guest's memory), and Linux copies, as it does for any process. In OS-1 the kernel is the
  host's own JavaScript, so the host copies. Either way each byte crosses once in each direction, so the bytes-copied
  count is the same; what differs is who does the copying and the checks.
- **C3.6, "the same argument, three times" is never named, and the WASI 0.3 paragraph is off-topic.** Fix. §3.9 is
  renamed "WASI and WALI: how much the boundary should say". It names the argument: how much the system-call
  interface itself should say about names, types and authority. It names the three answers: preview 1 (handles over
  a hand-written integer ABI), 0.2 (typed interfaces with generated copy code) and WALI (almost nothing: Linux's own
  calls, with handles and types left to modules above). WASI 0.3 shrinks to one sentence with its date and a pointer
  to Chapter 9.
- **C3.7, "component" is undefined and the canonical-ABI paragraph is a jump.** Fix. A **component** is defined in
  plain words: one or more modules packaged with a WIT world that lists, in rich types, what they import and export.
  Each side of a component boundary is another component or the host. New glosses: *core* means plain WebAssembly
  as in Chapter 1; `result<T, E>` means either a T or an E, with a tag saying which; `realloc` is a function the guest
  exports that reserves n bytes of its memory and returns their address; `own` and `borrow` are explained without
  Rust (the holder of an `own` handle must give it back, as `close` does, while a `borrow` is lent for one call and
  cannot be kept). The return-area sentence becomes one plain sentence. §3.10 also says which design the book prefers
  for a bad pointer, an error (OS-1, Linux) or a trap (generated code), answering the contradiction the progression
  section noted.
- **C3.8, PatchOS's broker code is the densest block.** Fix. The condensed TypeScript becomes eleven lines of
  simplified JavaScript, labelled as such, with no owners, jobs or queues. One sentence each defines *service* and
  *method*, *broker* and *grant*. "pulse-ir" is dropped from the code comment; the repository stays in the source
  card. The table that ends the section stays. The check still asserts that each condition the pseudocode shows is
  in `kernel.ts`. Declined: moving the section to Chapter 8 or 10. The brief puts the broker in this chapter as a
  third point in the design space, and Chapter 10's writer points back to it.

## Low findings

- **C3.9, five WAT constructs Chapter 1 did not show.** Fix: a two-sentence gloss under the listing, covering
  `(memory (export …) 1)`, `(data …)` (a data segment), `local.tee`, `drop` and `return`.
- **C3.10, "the seven instructions before `block`".** Fix: "the seven executed before `block` (when `open` succeeds,
  the `if`'s body and its `end` are skipped)".
- **C3.11, the stepper's "step" is a crossing.** Partly fixed. The footer now reads "steps so far", and the end label
  reads "the run ended after N steps". Both Try it callouts say that the timeline position, `step` in the link, counts
  crossings in this sketch. Declined: renaming the URL parameter. `step` and `rate` are the bench's timeline
  convention (STYLE.md §8), and `D.stepAt` reads `params.step`.
- **C3.12, POSIX relative paths rest on an unmentioned working directory.** Fix, inside the C3.4 paragraph: a POSIX
  process also has a working directory, here its user's home, and a path without a leading `/` is looked up from
  there.
- **C3.13, byte 0x29 in a 40-byte file.** Fix. The decoder reported where it had got to after skipping a name that
  ran past the end. `truncated` is now the first 34 bytes of `cat`. Those occupy 0x00 to 0x21, and the decoder fails
  reading byte 0x22, the first byte that is missing, which the text now says. The table, Figure 3.1 and the check
  follow.

## From "Counts and claims checked" and Progression

- §3.2's table gains the `nomemory` row (link phase; the browser's engine accepts it), so it matches Figure 3.1's
  eight refusals. The underflow message is given in full.
- §3.8's row 4 names the path `snoop` used (`../bob/diary.txt`).
- Chapter 3 now uses Chapter 2 once. In §3.3, `lift` from Chapter 2 turns `cat` into Mid, and its `_start` has
  exactly five calls, every one a call of an import. The text shows that no other instruction leaves the function,
  so the import list bounds the requests at the level of instructions too. The check asserts the count.
  Declined: moving Chapter 2, which is the coordinator's decision.
- "Error or trap": §3.10 now says that OS-1 and Linux report a bad pointer to a program that may recover, while
  generated code treats it as a bug and stops the component. The book's position is that both are right for their
  authors: a person writing the boundary by hand needs the error, and a generator does not.
- W3's pointers: "(Chapter 10)" is added where it helps: after Hardy's confused deputy, after "attenuation" in
  §3.11, and after WASI's *rights* in §3.9.
- Terms left as named only (Capsicum, libuvwasi, Zephyr, `path_open`, `fd_prestat_get`) stay that way. Each is a
  source's name, and the sentence around it says what it does.

## Also changed while revising

- *personality* (term inventory: used in Figure 3.1's caption before §3.5) is now defined in §3.3, where the two
  tables first appear. Figure 3.1's caption says "linked against its POSIX-style table (§3.4)".
- PatchOS's *dispatch* is now "when the queued request runs". The `own` bullet says the holder "drops" the handle by
  giving it back, so that "drop" in "three things are gone" is defined.
- The stepper's footer reads "steps so far", and its end label reads "the run ended after N steps".
- To pay for the additions, about 3,000 characters were cut elsewhere: register names in §3.4, WALI's details,
  the frontier section, and repetitions in §3.6 and Key points. The chapter is about the length of Chapter 1 by
  the same measure.

## What worked (keep)

§3.2's phase table and Figure 3.1. `WebAssembly.Module.imports(cat)`. `range`, `copyIn` and `copyOut`, with the
typed-array Careful. Figure 3.2. The `cat` numbers, all re-derivable. `snoop` turning into Hardy's story.
`reachable` over 22,220 paths. §3.7's traced constants. The §3.8 run table and "an error the program sees, not a
trap". Figure 3.6. "Three things are gone". The three-design table.
