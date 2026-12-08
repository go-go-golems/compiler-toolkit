# Implementation design

This work starts with binary and validation support for the final exception-handling form. Tags are their own module index space and carry a function type whose result list must be empty. `try_table` remains in the decoder's flat instruction representation with catch clauses on the instruction; its body follows using the existing block/end nesting scheme. Exception references are a distinct reference type and flow through locals and function signatures like the other value types.

The interpreter and native compiler need a common exception representation that can cross translated calls and native ABI frames. That is not safely approximated by reusing traps or JavaScript errors, and requires runtime and backend work beyond decoder/validator support. This implementation will record any incomplete execution path explicitly rather than treating exception instructions as traps.
