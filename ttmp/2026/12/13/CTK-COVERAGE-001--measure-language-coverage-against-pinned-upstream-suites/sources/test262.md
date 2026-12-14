# What the JS gate measures

The pinned [Test262 revision](https://github.com/tc39/test262/tree/380d42b73e4b386bdd4364655ca130b03c3ba735/test) has **54,117 JavaScript files** under `test/`. A file may be a fixture, may depend on other files, or may describe several execution modes. This inventory counts paths. It does not assign a percentage to the ECMAScript specification.

| Directory | .js files | CTK JS selection |
| --- | ---: | --- |
| annexB | 1,086 | Outside fetch |
| built-ins | 23,899 | Outside fetch |
| harness | 117 | Outside fetch. Test helpers in the separate top-level `harness/` are available. |
| intl402 | 3,405 | Outside fetch |
| language | 24,115 | Metadata filter and sampling |
| staging | 1,495 | Outside fetch |

The CTK runner excludes 283 fixtures, 817 module cases and 4,786 async cases according to its first matching exclusion. This leaves 18,229 language paths on Ign. Sampling every eighth sorted path starting with the first selects 2,279 on native. The remaining 15,950 eligible paths have no scheduled native result.

## Reading a recorded result

The [snapshot](test262-snapshot.json) represents the `test262/js` demands of r4990 on tree `1af97978d27dc473`. The complete list of engine-qualified outcomes agreed between x64 and AArch64. The parent request failed on separate numeric tests. The [gate receipt](../../CTK-JS-RESTRUCTURE-001--javascript-frontend-and-host-execution/sources/js-front-test.txt) identifies both results. These are historical measurements. The inventory gate checks them against the present lister and source digest without executing the programs again.

| Route | Count | Evidence |
| --- | ---: | --- |
| Ign pass | 16,289 | Includes correct rejection of syntax negatives |
| Ign known failure | 1,940 | Reported by the runner |
| Native selection failed on Ign | 257 | Rejected before native execution |
| Native selection passed as an early or parse negative | 531 | Satisfied by the frontend |
| Passed on the native path | 742 | Reached the native batching path and passed |
| Failed on the native path | 749 | Includes compilation and execution failures |

The nominal native count of 1,273 passes includes 531 early negatives. Native batching receives 1,491 candidates. An execution failure cannot be inferred from the 749 failed candidates without looking at the compilation and runtime records. The existing gate enforces aggregate minima. The audit records individual failures so a future run can detect a change of identities even when totals agree.

## Reproduce

The GitHub API truncated the recursive repository listing. The [snapshot collector](../scripts/test262-snapshot.py) reads each section separately, requires a complete tree, and records each sorted path digest. It consumes a gate JSON export. The [inventory checker](../scripts/test262-inventory.mjs) checks the sparse fetch digest, the language path set and the actual `--list-items` output. It uses the same selection and metadata code as the runner. Each absent failure name is a pass only after the selected item digest matches. Use the gate for all tests.

```sh
# The original request returns failure for an unrelated suite. Inspect its result.
npm run -s gate -- wait r4990 --json /tmp/ctk-r4990-ledger.json
python3 ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/test262-snapshot.py /tmp/ctk-r4990-ledger.json
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/76-test262.ts
npm run -s gate -- test --here --base 1aa481b --suites js/inventory
npm run -s gate -- unlink 76-test262.local.ts
```

The [counts](test262-counts.json) are the INVENTORY line in the job log. The [receipt](test262-2.txt) records the gate outcome.
