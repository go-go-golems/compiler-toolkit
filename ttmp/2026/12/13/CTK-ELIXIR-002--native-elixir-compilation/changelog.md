# Changelog

## 2026-12-13

- Initial workspace created

- Added [Terms calls and collection in compiled Elixir](design-doc/01-terms-calls-and-collection-in-compiled-elixir.md) and linked the [roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots.
- Preserved defining-program dispatch on returned closures and dropped unused captures after reproducing both review findings.

## 2026-12-13

The integrated Elixir tests passed 26 per mode plus typechecking. The earlier r5464 measurements cover the tail and allocation experiments. The project report is published in go-go-parc.
