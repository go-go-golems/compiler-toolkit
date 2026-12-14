---
Title: Compiling Common Lisp strings and characters to Mid
Ticket: CTK-CL-006
Status: active
Topics:
    - testing
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Representing scalar characters and mutable strings in a compiled Lisp program."
LastUpdated: 2026-12-13T23:21:24.416878244-05:00
WhatFor: "Explain text operations and the measured change in ANSI coverage."
WhenToUse: "Studying or extending CTK Common Lisp."
---

# Compiling Common Lisp strings and characters to Mid

A Common Lisp program can distinguish the symbol A, the character `#\A` and the string `"A"`. It can compare the contents of two strings and separately test whether the two references denote the same object. It can modify an element of a string created at runtime and then observe the change through another binding. Preserving these distinctions requires a value representation, a memory layout and an observation protocol that agree across the reader, compiler and execution engines.

CTK-CL-006 implements those operations in the Common Lisp frontend on CTK Mid. The implementation adds **176 direct matches** against original ANSI expressions, raising the total from 232 to 408. Ten further bodies matched with specialized test helpers, raising that independent count from 17 to 27. The underlying registry still contains 21,829 names. This chapter explains the representation and the experiments that establish those results.

## Following one expression through compilation

Consider a [compiled function](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/examples/text.lisp) with one integer argument.

```lisp
(defun main (n)
  (let* ((s (make-string (+ n 2) :initial-element #\a))
         (copy (copy-seq s)))
    (setf (char s n) #\Z)
    (values (length s) (char-code (schar s n)) (string/= s copy)
            (string-equal s (string-downcase s)) (equal copy s))))
```

When N is 1, both strings initially contain `"aaa"`. The assignment changes S to `"aZa"`. COPY still contains the original characters. The five results are `3, 90, 1, T, NIL`. Length counts the three stored characters. The code of the replacement is 90. STRING/= returns the position of the first disagreement. The fourth result establishes case-insensitive agreement with a transformed copy. The final result establishes that COPY retained its original contents.

The native workspace test runs this function at N equal to 0, 1 and 8. The first argument is particularly useful because a successful string difference can return the integer zero. In Common Lisp zero is true. The failure value NIL has its own distinct representation.

## Reading text while preserving source meaning

The earlier scanner split the source into lines and treated a semicolon as the beginning of a comment. That rule is valid only when the reader is outside a literal. In `#\;` the semicolon denotes a character, and inside `"a;b"` it is ordinary string data. A character literal can similarly consume a parenthesis or quote that would otherwise affect parsing.

The [reader](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/read.ts) advances through Unicode scalar values while maintaining line and column positions. The string scanner treats a backslash as a request to take the next character literally. It accepts a literal newline. The character scanner recognizes the dispatch prefix before testing whether its first value is a delimiter. It then resolves single characters and supported names such as Space, Newline and Tab. Ordinary symbols still fold to uppercase. String contents and single character spellings retain their case.

The compiler accepts trusted, single-package programs. Literal storage, code conversion and indexing use Unicode scalars, including characters beyond the basic multilingual plane. Classification, case mapping and case-insensitive relations use the ASCII repertoire. The distinction matters for programs that expect full Unicode case behavior. The app does not claim support for those operations on other alphabets.

## Using one word for every value

The frontend continues to pass one i64 word per value. Even words are signed source integers shifted left one bit. A symbol occupies a word ending in binary 01. Previously, cons addresses needed only a separate low-bit pattern. Extending the set of types uses the full alignment of those addresses.

| Kind | Representation |
| --- | --- |
| Integer n | 2n |
| Symbol with program-local index i | 4i + 1 |
| Cons at aligned address p | p + 3 |
| Simple string at aligned address p | p + 7 |
| Character with scalar code c | 16c + 11 |

The addresses of pairs and strings are multiples of sixteen. A tag test for a pair therefore examines all four low bits. A two-bit test would also classify a string and a character as pairs. Local tests explicitly check those negative cases.

A string begins with its tagged integer length. The next words contain tagged characters in order. The element at index j is located at byte address `p + 8 × (j + 1)`. This representation spends eight bytes per character. It allows a direct load or store and uses the same character format inside a list, a multiple-value result and a string. An astral character uses one slot. For example, `"x🦉z"` has length three, and the element at index one has code 129417.

The compiler emits static strings into the same Mid data segment as literal pairs. When a text operation can inspect a symbol's spelling, the compiler also emits a table of references to symbol-name strings. Literal storage and symbol names precede the first writable allocation address. The assignment path checks that the target is a string, that the index lies within the length and that the destination is in the writable region.

## Allocating objects that cross pages

The previous allocator issued a fixed sixteen-byte cell. A string with n characters instead needs n + 1 words before alignment. Rounding to an even word count preserves the sixteen-byte alignment for the next object. With the first memory page reserved for the existing shadow stack, the linear-memory allocator tracks a single frontier for both object types.

The required page count for an object ending at exclusive byte offset e is `1 + ((e − 1) >> 16)`. Using e minus one handles an object that ends exactly on a page boundary. The allocator checks size and address arithmetic, compares the required count to the current page count, and grows memory by the difference. It then records the new frontier. Repeated invocations restart at the end of the literal image while keeping any pages already obtained.

One WebAssembly test constructs a string with 8,192 character slots. These slots alone occupy a full 65,536-byte page. The header forces the object to cross a page boundary. The program replaces the last element, places the string in a cons and returns the string, the cons and a substring. A second invocation doubles the length. This verifies growth by multiple pages and tests that a decoded string is the same host object as its occurrence in the returned pair.

## Ordering, bounds and equality

A source expression supplies keyword arguments in its own order. The compiler first evaluates the positional arguments and all keyword values from left to right. It saves the primary value of each. Only then does it assemble the fixed sequence of bounds expected by the comparison code. For repeated keyword names the first occurrence supplies the selected value while later expressions still execute.

The [Mid lowering](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/text.ts) compares two selected intervals. It keeps one cursor in each string. At each position it first checks whether either interval has ended. When one ends first, the remaining lengths determine the order. Otherwise the compiler compares the character codes and advances both cursors on equality. The first unequal position or the end of the common prefix decides the relation. A successful ordering or inequality operation returns the absolute cursor in the first string. Thus `(string/= "zzabc" "abd" :start1 2)` returns 4. Returning a relative offset would incorrectly produce 2.

Character predicates have different arity rules. For a monotone comparison, adjacent pairs suffice. For CHAR/= and CHAR-NOT-EQUAL every pair must differ. The sequence A, B, A passes both adjacent inequality tests and fails the required first-to-last comparison. The emitted code compares all pairs after evaluating all arguments. The number of comparisons grows quadratically with argument count for those two operations.

EQ and EQL continue to compare string identity. EQUAL compares string contents. EQUALP ignores ASCII case when comparing strings or individual characters. TREE-EQUAL with its default leaf comparison still uses EQL. This distinction required changing the resolved recursive list routines, including comparisons between strings inside nested lists.

## Observing compiled values

The host acquires the current DataView after invocation because growing memory can replace the backing buffer.

```ts
const app = compileSource(String.raw`(values 'a #\a "a" (string/= "aBc" "abc"))`);
const vm = instantiate(app.program);
const raw = vm.invoke('run', []);
app.decode(raw, vm.mem0().dv).values;
// ['A', { character: 'a' }, { string: 'a' }, 1n]
```

Symbols retain their existing uppercase string representation in the host. Characters and simple strings have distinct object fields. A per-observation map preserves identity among references in the same result sequence and the final dynamic bindings. Decode before the next invocation reuses the program's memory.

The SBCL differential also needs an unambiguous serial form. Each character result carries a distinct prefix and a decimal scalar code. Each string result carries a separate prefix followed by dot-separated codes. Whitespace, embedded zero and punctuation no longer affect token boundaries. A nested pair still encodes its CAR and CDR independently.

## What the complete inventory established

The first probe compiled every registered expression in the [pinned ANSI suite](https://github.com/sbcl/ansi-test/tree/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b). It identified 186 new original bodies for review. Four of those expressions exercised COPY-SEQ or SUBSEQ with list arguments. The initial implementation used a string-only path. The review exposed this gap before execution. The resolver now selects the representation at runtime and sends list arguments through a compiled list traversal. The final run checked all 186 reviewed originals against SBCL and the suite's expected result sequences.

| Outcome | Before | After |
| --- | ---: | ---: |
| Verified original | 232 | 408 |
| Matched with specialized helper | 17 | 27 |
| Accepted printed form without verified original | 1 | 1 |
| Compiler refusal | 21,579 | 21,393 |
| Registered names | 21,829 | 21,829 |

The [per-name transition analysis](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/transitions.json) shows no loss of previously verified coverage. Of the 176 new direct matches, 95 come from the strings chapter, 63 from characters, 14 from sequences, two from numbers, one from data and control flow and one from conses. The 10 new specialized-helper observations stay outside the direct count. Of the previous 348 originals whose only recorded family was text, 136 now verify and 212 remain blocked. The first rejection in 198 of the remaining 212 is an unclassified call. Identifying those operations is the next useful measurement before selecting further text work.

The [HyperSpec reference index](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-reference.md) maps 149 source spellings to local reference pages. In 435 matched bodies, 117 of the spellings occur as syntactic heads. That observation cannot establish execution of an operator in a branch that a test never enters. The index helps locate relevant test names. The separate [workspace suite](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/test/text.test.ts) checks representation, edge cases and cross-engine behavior without increasing the upstream counts.

## Reproducing the result

The source compiler landed at `de31ec4`, the checked inventory at `de53c18` and the refreshed reference map at `d4cab03`. The [application coverage notes](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/test/ANSI.md) give the ticket-local gate commands. The x86-64 local checkpoint on tree `cdd0842a8ba95731` passed the full inventory, type checking and 111 workspace tests in each toolkit check mode. The [dual-host submission](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/dual-host.txt) records the separate request `r5744` for x86-64 and AArch64. Submission alone supplies no dual-host verdict.

To reproduce the transition counts from the saved observations, run [the analysis script](file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/scripts/01-text-delta.py) against the adjacent CTK-CL-005 and CTK-CL-006 ticket files. It joins by name, rejects different populations and keeps specialized helper observations separate. This permits a later compiler change to be evaluated against the same population without conflating translation, syntactic acceptance and verified behavior.
