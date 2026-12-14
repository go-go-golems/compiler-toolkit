# Verification and performance tools

[Repository](../README.md) · [Contributing](../CONTRIBUTING.md) · [Gate user guide](gate/docs/user-guide.md) · [Gate configuration](../.gate.d/)

## See what a change would run

From the repository root after `npm ci`, preview a change to a toolkit test. This reads the local configuration and runs no suites.

```sh
npm run -s gate -- plan test --changed packages/toolkit/test/examples.test.ts
```

Look for `test/packages/toolkit`. Replace `--changed packages/toolkit/test/examples.test.ts` with `--base origin/main` to plan the changes in your checkout. [Contributing](../CONTRIBUTING.md#check-a-change) explains how to execute the plan and interpret the result.

## Choose a tool

| Tool | Question it answers | Where it runs |
| --- | --- | --- |
| [Gate](gate/README.md) | Which suites does this tree reach, and did the required items pass? | Plan locally. Execute locally with `--here` or on the shared scheduler. |
| [Benchmark runner](bench/README.md) | How do compiler builds and execution engines compare on the same workload? | Gate checks results. Use [`uu.sh`](bench/uu.sh) for timed measurements. |
| [JavaScript benchmarks](bench-js/README.md) | How do JavaScript programs compare across CTK and V8 configurations? | See the workspace's workload and timing instructions for uu. |
| [Shared host protocol](uu/README.md) | Where are the toolchains, datasets and reserved timing CPUs? | For maintainers with access to uu. |

Gate checks program behavior and suite counts. Timing and size are measurements. For a change to an optimization, [record pass activity](../packages/toolkit/docs/optimization-studies.md) as well as end-to-end performance. A pass can change a program without making execution faster.
