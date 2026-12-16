# Review notes: Chapter 11 (from review/partIIIa-newcomer.md)

| finding | severity | decision | change |
|---|---|---|---|
| F11.1 "tap", "subscriber", "message bus" undefined | medium | fix | §11.1 now defines the message bus (the path every OS-4 message takes through `Postbox.lift`), a *tap* (a filter with an endpoint) and its *subscriber*, before §11.3 uses them. |
| F11.2 PCC is vocabulary without an example | medium | fix | §11.7 gains a worked verification condition for the two-instruction filter `to == files && op == error` and for one `byte[0]` load, and one sentence on what "checking a proof is type checking" buys. |
| F11.3 who may install a tap | medium | fix | New paragraph in §11.8: installing a tap is privileged in this toy kernel (only the system's setup code calls `tap`); a capability design would require a key to the bus with a watch right attenuated to endpoints (Chapter 10), and why OS-5's keys are set aside here. |
| F11.4 "the argument of 1993 reverses" | low | fix | Rewritten as the reviewer suggests: the interpreter is still slow, but compiling becomes trivial. |
| F11.5 fetch is eleven steps, listing shows ten | low | fix | "eleven steps: these ten and the `br $next` that brings control back; `RET` has no `br`, so its fetch is ten". |
| F11.6 the −5 of 161k − 5 | low | fix | One sentence explains the first clause has no `AND`, and `RET` plus setup cost 5 less than an `AND`. |
| F11.7 the value of `ANY` | low | fix | §11.3: `ANY` is −1, 0xFFFFFFFF unsigned, a value no field holds. |
| F11.8 `local.tee`, `offset=` | low | fix | A parenthesis at their first use in §11.3. |
| counts: fetch and dispatch shades too close in Figure 11.1 | (count note) | fix | Fetch is now the dark fill, dispatch light grey, stack white, work red. |
| counts: Walkthrough 11.1 has no `dce` frame | (count note) | decline | The walkthrough draws what the root reaches, which `dce` does not change; the last caption already says `dce` erases the unreachable values. |
| counts: the fourth filter's source is never shown | (count note) | fix | The table row now shows the source. |
| counts: "31 extra receives" | (count note) | fix | §11.8 now says the watcher's 32 receives become one receive (the error itself) and 32 calls of the filter. |
| progression: TCB used in substance in §11.2 | (progression) | fix, lightly | §11.2 points forward: "Chapter 13 calls this set the trusted computing base and measures it". The definition stays in Chapter 13, which the brief assigns it to. |
| progression: `bind` clashes with Chapter 9 | (progression) | fix | §11.4 says "bind, a pass of this chapter's, not Chapter 9's bind". |
| progression: engine isolation called hardware (F13.7, §11.2 row) | low | fix | The §11.2 row is now "hardware or engine", checked "by the MMU, or by the engine (§1.4)". |
| progression: OS-5 keys not used | (progression) | fix | Covered by the F11.3 paragraph. |
| term inventory: networking terms (IP type, TCP port), page replacement, buffer cache, loadable kernel module | (inventory) | decline | They appear only in historical descriptions and examples whose point survives without them; glossing each would lengthen a chapter already near the limit. "Loadable kernel module" is now glossed in the §11.2 table's sentence. |
