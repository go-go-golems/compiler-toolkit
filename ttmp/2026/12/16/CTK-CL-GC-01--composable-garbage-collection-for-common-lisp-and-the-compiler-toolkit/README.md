# CTK-CL-GC-01

Read the [ticket index](index.md) for the design and its status. The [guide](design-doc/01-designing-and-measuring-a-generational-lisp-heap-with-reusable-collector-components.md) separates code that runs in this ticket from the proposed runtime.

## Reproduce the first experiment

Run from the repository root. Only the offline reader consumes archived records. Gate owns all execution of the application. Link this ticket in a clean worktree with the dependencies installed. The suite imports the data registration from CTK-CL-017.

```sh
ticket=ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit
python3 -B "$ticket/scripts/04-audit.py" | cmp - "$ticket/sources/03-study.tsv"
npm run -s gate -- link "$ticket/gate/84-age.ts"
npm run -s gate -- test --base dbf24a3 --also cl/gc-age --suites cl/gc-age
npm run -s gate -- unlink 84-age.local.ts
```

`cl/gc-probe` is the shorter check for the plan builder and controlled graphs. The service suite starts with the same controls. The trace summary is deterministic for the archived runs. Independently produced images need not produce identical counts. Assert reachability and the application results.

The sources include failed control captures from development. `02-control` and `02-named` diagnose an iterator that originally dropped metadata edges. `02-forward` and `03-study` show the correction.
