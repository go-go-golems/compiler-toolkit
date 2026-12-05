# compiler-toolkit

A composable compiler toolkit, and compilers built on it.

| Path | What it is |
|---|---|
| [`packages/toolkit`](packages/toolkit) | [`@go-go-golems/compiler-toolkit`](https://www.npmjs.com/package/@go-go-golems/compiler-toolkit): IRs, passes, rewrite rules, lowerings, a standard library of compiler algorithms, and provenance from every output back to the source. Start with its [README](packages/toolkit/README.md) and [guide](packages/toolkit/docs/guide.md). |
| [`apps/`](apps) | Real compilers written with the toolkit, each its own package. |

The repository is an npm-workspaces monorepo. The applications depend on the toolkit through the workspace link, so
a change to the toolkit and the application that needs it are built and tested together.

```sh
npm install     # once, at the root
npm test        # every workspace's tests
```

Everything here is TypeScript, run directly by node (type stripping) in development: node 22.18 or later. The toolkit's
package is built to JavaScript with declarations, and needs node 22 or later.

## License

MIT; see [LICENSE](LICENSE).
