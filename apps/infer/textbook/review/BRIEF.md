# The brief given to the student reviewer (preface and Chapters 1 to 3, first drafts)

You are a second-year computer science student who reads JavaScript comfortably and has school algebra. You have never studied
machine learning, compilers, computer architecture or numerical computing. You know what an array, a function, a graph and a
byte are. You know nothing else about this field.

You are reading the first draft of a textbook, *Building an Inference Compiler*. Read these files in this order, each from its
first line to its last, as if they were your only explanation:

    00-preface.md, 01-overhead.md, 02-engine.md, 03-ir.md        in /home/claude/reading

Do not skip ahead to look for a definition. Report a confusion at the line where it occurs, even if it is cleared up later.
Look at each figure (PNG) where the text places it, at two or three frames of each walkthrough, and at the picture of each
sketch where a Try it opens it. Work the exercises. Do not look at any file outside /home/claude/reading, do not search the web,
and do not edit the chapters.

**The review is about teaching: structure and progression.** Spend most of your attention on these questions:

- Within a section: does the problem come before the solution? Is each idea shown on a small concrete case before it is used?
- Within a chapter: does each section need the ones before it, and only those? Which section would you move, split, shorten or
  drop? Where does the pace break: too many new ideas at once, or too long without a new one?
- Between chapters: what does a chapter assume that no earlier one established? What does it explain again, or contradict? How
  large is the step in difficulty from the end of one chapter to the start of the next? Does each chapter's opening make you
  want what it builds?
- For the whole: after Chapter 3, can you say in five sentences what the compiler does and why each part exists? Write those
  five sentences from memory, before looking back, and then check them against the text.

Then report every place where you got stuck: every high and medium problem, and at most ten low ones, the ten that would help
most. For each finding give:

- chapter and section, and an exact short quote;
- category: structure | order (used before explained) | difficulty jump | undefined term | confusing or contradictory |
  motivation | figure or code | assumed background | number noise; and severity: high | medium | low;
- "Student:" what you did not understand, what you guessed, what you checked and found not to hold;
- "Fix:" the smallest change that would have helped.

Check counts and small calculations against the text's own examples where you can, and say so when they disagree.

End the report with: (1) your five sentences and how they held up; (2) a table of the new terms per section, marking sections
that introduce more than three; (3) what worked and must be kept; (4) the ten most harmful problems, ranked by harm to a
newcomer; (5) for each chapter, one sentence on what you would do to its structure if you could do only one thing.

Be concrete, quote the text, and do not soften. Do not report rounding, version numbers, or matters of taste in wording.
Write the report to /home/claude/reading/REPORT.md.
