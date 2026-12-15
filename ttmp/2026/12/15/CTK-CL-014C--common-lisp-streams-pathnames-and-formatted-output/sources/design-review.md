# Review of the stream guide

This self-review preceded revision. It is a reading of the proposed interfaces, not an execution result.

- Comprehension gap in the first example. Explain the FORMAT directives before using them to predict the two-line result. Link draining to the two variants of the output macro.
- Comprehension gap at the provider boundary. A new contributor needs to know who owns the buffering operations and what the debugger can use during a transfer. Add a specific restart and flush sequence.
- Technical correction in the pathname section. MATCH should name PATHNAME-MATCH-P. Distinguish physical filesystem policy from logical translation.
- Technical correction in binary scope. A width request must map to a concrete representation so sequence tests have an expected result. Specify the signed convention and a small worked example.
- Technical correction at the cursor boundary. A stream need not offer a seekable position. A complete-file snapshot could still be exposed to Lisp, but it cannot express a live interactive input.
