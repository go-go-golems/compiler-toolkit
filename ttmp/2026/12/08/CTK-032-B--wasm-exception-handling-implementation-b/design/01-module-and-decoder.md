# Module and decoder representation

This worktree starts the final exception handling proposal in the module model. Tags occupy a distinct index space and are represented by `TagType { type }`; tag imports and definitions preserve the function type index, and tag exports use external kind 4. `exnref` joins the nullable reference value types, while table reference types remain unchanged. Exception handling is enabled in the default Wasm 2 preset and absent from Wasm 1.

The decoder reads section 13 in spec order between memory and global, validates the tag attribute byte while decoding, and reads exception opcodes through the common opcode metadata. The validator checks tag function types have no results and checks `throw` operands against the referenced tag parameters. Native exception transfer and `try_table` remain to be implemented.
