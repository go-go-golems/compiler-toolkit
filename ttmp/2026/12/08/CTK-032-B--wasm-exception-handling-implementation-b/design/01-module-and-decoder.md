# Module and decoder representation

This worktree starts the final exception handling proposal in the module model. Tags occupy a distinct index space and are represented by `TagType { type }`; tag imports and definitions preserve the function type index, and tag exports use external kind 4. `exnref` joins the nullable reference value types, while table reference types remain unchanged. Exception handling is enabled in the default `WASM3` preset; `WASM2` stays pinned to the v2 spec suite's feature set, and Wasm 1 remains unchanged.

The decoder reads section 13 in spec order between memory and global, validates the tag attribute byte while decoding, and reads exception opcodes through the common opcode metadata. The validator checks tag function types have no results, checks `throw` operands against the referenced tag parameters, and validates `try_table` clause payloads and labels. Tag imports/exports are rejected when the active feature set does not enable exception handling.

## Interpreter exception representation

The interpreter stores the pending exception on the current `Instance` as a `WasmException` containing a `TagInst` identity and the payload values. Calls within an instance return dummy results on an uncaught callee exception; the translator emits a pending check immediately after each call in EH-enabled modules and routes matching payloads to the nearest statically known `try_table` label. An unmatched exception propagates through the caller's own check. The outermost invocation clears the pending state and throws the same `WasmException` at the JS boundary. `catch_ref` returns that exception object, and `throw_ref` reuses it.

The mid interpreter has internal EH operations for setting, inspecting, reading and clearing pending exception state. The interpreter executes `throw`, `throw_ref`, `try_table`, tag matching, catch-all handlers and propagation across Wasm frames. EH modules are rejected explicitly by the native compile and Wasm round-trip entry points until the x64/AArch64 unwind runtime and corresponding backend lowering exist. Modules without EH instructions do not receive the interpreter's per-call pending checks.
