# Review notes: what the revision changes, and what it keeps

Written before revising, from `01-newcomer.md` (10 high, 24 medium, 10 low findings). H, M and L are its numbers.

## Technical corrections (the text was wrong)

- H3: P is what WebAssembly reaches on this processor. PyTorch's own kernels do 87 GFLOP/s on it. Say so where P appears.
- H2: the measured points rise from R = 4 to R = 8, where the model says memory no longer limits. The example does not teach
  the model. It leaves the chapter together with the model (H1).
- M7: the 1.7 µs between the two histograms are not allocation alone (1.2 of them are).
- M6: Figure 1.2 ends above the median quoted beside it, and the harness's default warm-up is shorter than the text's advice.
- M18: the plan does not record element types.
- M21: the run side did change in Chapter 3: `load` receives another table of kernels.
- L5: the second gap in the engine file is after b2, and Figure 2.5 left it out.

## Structure

| finding | change |
|---|---|
| H1, H2, L6 | The roofline leaves Chapter 1. Text, figure, sketch and checks are kept in `parked/08-roofline/` for Chapter 8, the first with a memory-bound kernel. One sentence in §1.6 names memory as a third limit. |
| H4 | "What is known before the first request" follows directly on the overhead measurement and defines the compiler there. Vector arithmetic comes after it, as the second half of the compiler's work. |
| M9, L4, M11 | Batches open §1.4. The slope is called s. |
| M14 | §1.4 says what to expect: for our own program the decisions are the small part, and why they are removed first. |
| H5, H6, M16, M17 | Chapter 2 plans and runs in memory first and has its answer in §2.3. Ordering, the engine file and the byte format are then repairs to a working program. The byte format is §2.7, marked as optional. |
| H7 | Use–def chains and the argument from rewriting move to Chapter 4 (`parked/04-use-def/`). |
| H8, M22 | The meanings and the type rules are plain JavaScript tables in two different sections. The library's calls are listed in one table before the first listing that uses them. `at` is printed. |
| H7, H9, H10 | Chapter 3 follows one question: which of the five wrong engines is caught now? Definitions, interpreter, tolerance and `agrees` catch two. Types make random networks possible, which catch a third. The verifier and ONNX Runtime take the mistakes that both sides share. The chapter ends with the opening table filled in. |
| M15 | The map is corrected (IR, plan, checks) and opens Chapters 2 and 3 with the finished boxes filled. |
| M2 | The preface's rule becomes: problem, small example, name, code. |
| M24 | Exercises with answers after §1.1, §2.2, §2.4, §3.3 and §3.6. |

## Gaps closed by a sentence, a line of code or a table

M1, M3, M4 (`f` is defined in the listing that uses it first), M5 (`add` is the first kernel shown), M8, M10, M12, M13, M19,
M20 (one table of names per stage), M23, L1, L2, L3, L7, L8, L9, L10.

## Declined

- M10, in part: the table of removed steps in §1.4 keeps its numbers, because the exercise of subtracting them is the point.
- H6, moving the byte format to an appendix: it stays in the chapter, because reading a real file is part of a complete path,
  but late and optional.

## Keep

The one network and its operator table; `call` with five steps; the line fit; the table of facts beside `specialize`; the
session that opens Chapter 2; Figure 2.4; the whole runtime on one page; the table of limitations; the engine that scores
348; the two "nothing" rows; the cancelling sum; planted bugs; the network that returns as a failure.
