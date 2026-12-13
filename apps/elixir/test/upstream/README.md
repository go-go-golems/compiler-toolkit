# Elixir Kernel examples

These tests adapt Elixir v1.15.1 at commit [f1e5d770eaa6841cc9536be35794c867774d0dbc](https://github.com/elixir-lang/elixir/tree/f1e5d770eaa6841cc9536be35794c867774d0dbc). The Elixir Project distributes the originals under the [Apache License 2.0](LICENSE).

The extractor selects five of six examples in the [Kernel =/2 group](https://github.com/elixir-lang/elixir/blob/f1e5d770eaa6841cc9536be35794c867774d0dbc/lib/elixir/test/elixir/kernel_test.exs#L30-L84). The sixth needs list concatenation in patterns and charlist sigils. It also selects the [arithmetic literal example](https://github.com/elixir-lang/elixir/blob/f1e5d770eaa6841cc9536be35794c867774d0dbc/lib/elixir/test/elixir/kernel/fn_test.exs#L6-L9). No other Fn or Kernel groups are included.

The generated module retains the expressions under test. It replaces ExUnit assertions on literal integers or booleans with literal matches, provides the two identity helpers and returns `:ok` after the last check. Every failing match raises. The ordinary test loads the saved parser output. The live suite reparses it and compares the six outcomes with the same adapted functions on BEAM. Neither command runs the complete ExUnit suite.

Regenerate from the repository root with Elixir 1.15.1 on OTP 26 and curl. The extractor checks both Git blob IDs before parsing.

```sh
elixir ttmp/2026/12/13/CTK-ELIXIR-002--native-elixir-compilation/scripts/extract-exunit.exs > apps/elixir/test/upstream/kernel.ex
cd apps/elixir
elixir src/quote.exs kernel.ex < test/upstream/kernel.ex > test/upstream/kernel.json
```
