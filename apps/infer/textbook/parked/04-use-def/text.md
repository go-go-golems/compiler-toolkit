<!-- Parked after the first student review (review/02-notes.md, H7). For the opening of Chapter 4, where rewriting needs it.
Show three lines of JavaScript that assign h twice, and say what would be lost if a merged addition had a second use. -->

Inside the compiler there are no names to look up. An operation holds references to the values it uses, and each value holds references to the operations that use it. The links from a value to its uses, and from each use back to the definition, are called **use–def chains**.

<!-- fig:03-ir/uses -->

**Figure 3.1.** The digit network with its use–def chains. Each arc runs from the line that defines a value to a line that uses it. In this network every value is used exactly once.

The links answer the questions that rewriting asks. Can this relu be merged into the addition before it? Only if nothing else uses the addition's result, which is a look at its list of uses. Is this value needed at all? Not if the list is empty.

