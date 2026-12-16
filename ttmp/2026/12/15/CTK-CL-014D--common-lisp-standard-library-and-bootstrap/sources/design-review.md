# Bootstrap guide review

The review checked the proposed translation and current file loader without executing Lisp.

- Comprehension gap near the manifest. Show an actual expansion dependency and explain how a symbol gets its defining package. Earlier DEFUN compilation by itself does not make a helper callable in the compiler world.
- Comprehension gap in the scan trace. Explain ordered list accumulation and the distinction between natural loop termination and a RETURN during FINALLY.
- Technical correction around LOAD-TIME-VALUE. Identify the chosen ordering relative to sibling forms as implementation-dependent. Specify separate timing for COMPILE, file compilation and immediate evaluation.
- Technical correction in the structure section. A descriptor from one world cannot be stored as a class identity in another. Name the relocatable identifier, verify its layout and restore sharing using reserved literal references.
- Technical correction for list algorithms. A single forward traversal cannot implement general set membership with an arbitrary predicate. Limit the traversal statement to linear scans.

## Review before implementation at 6ee5053

The earlier assumptions were checked against the integrated streams, type and package code. Three read-only reviews covered the actual set and tree owners, the LOOP execution model and the structure phases. The review changed five decisions.

1. Preserve DOLIST and DOTIMES and list-sets.ts. Earlier tickets already installed and tested them.
2. Treat a name, a callable function, a macro binding and a verified program as different observations. Direct compilation of AND and the missing macro cell gave different answers in the same Session.
3. Use CTK.LIBRARY with CL imports. A measured two-module probe failed in CTK because DEFUN did not refer to the standard symbol. Include this failure and the corrected construction.
4. Compile structure layouts before making ordinary generated function definitions callable at load. Make the roles visible in the diagram and preserve the distinction for #S.
5. Use the existing unit relocation and root map for initializer results. Preserve the lexical isolation of each form and the dynamic context for both immediate and file compilation.

The before table is a reference-host comparison of roles, not a specification of the exact number of CL standard classes or setf functions. The work on generated structure tests needs a separate review from the review of literal sources.
