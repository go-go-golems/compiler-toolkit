# Typed regions and lowering

[Start with the two examples](index.md#review). Use `git diff 72ba929d..42044efc` to review only the changes
that let both clients use the same toolkit. The base contains the circuit work from PR 139.

For the array client, change `.keep(...)` to `.same(...)`. The operation still owns its body. A direct caller
of a registered lowering case also passes the binding context as the fifth argument. See
[the flat client](../../../../../packages/meaning/src/lower.ts) and [region tests](../../../../../packages/toolkit/test/regions.test.ts).
