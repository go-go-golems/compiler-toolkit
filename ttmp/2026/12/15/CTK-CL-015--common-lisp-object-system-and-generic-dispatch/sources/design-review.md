# Object protocol guide review

The author read the complete draft and checked dispatch and storage by hand.

- Comprehension gap in the opening example. Explain that a reader returns a slot and a writer is separately callable. Include the visible order of an around, before, primary and after combination.
- Comprehension gap in class precedence. Define an edge and what an incoming edge means before giving the algorithm. Separate the tie case from a diamond without a tie.
- Technical correction to class updates. The first use in the redefinition example is AMOUNT, so the first layout check can occur before REVISION.
- Technical correction to selection and storage. Treat NO-APPLICABLE-METHOD as a terminal path, distinguish SLOT-EXISTS-P from missing-slot operations, pass T to standard shared initialization and give the key a generic identity. Clarify rooting of host metadata.
- Technical correction to evaluation. Specifying a named combination operator must not force eager evaluation of AND and OR method bodies. Preserve the existing example and retire the idea of an array of eager results.
