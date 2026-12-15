# Bootstrap guide review

The review checked the proposed translation and current file loader without executing Lisp.

- Comprehension gap near the manifest. Show an actual expansion dependency and explain how a symbol gets its defining package. Earlier DEFUN compilation by itself does not make a helper callable in the compiler world.
- Comprehension gap in the scan trace. Explain ordered list accumulation and the distinction between natural loop termination and a RETURN during FINALLY.
- Technical correction around LOAD-TIME-VALUE. Identify the chosen ordering relative to sibling forms as implementation-dependent. Specify separate timing for COMPILE, file compilation and immediate evaluation.
- Technical correction in the structure section. A descriptor from one world cannot be stored as a class identity in another. Name the relocatable identifier, verify its layout and restore sharing using reserved literal references.
- Technical correction for list algorithms. A single forward traversal cannot implement general set membership with an arbitrary predicate. Limit the traversal statement to linear scans.
