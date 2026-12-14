# Changelog

## 2026-12-13

- Opened CTK-REPRO-001 with five linked reproduction studies.
- Added the [guide](design-doc/01-research-program-and-coverage-matrix.md) and [recorded probe](sources/probe.txt) against main at 5490a1b. Implementation remains open.

- Integrated the first five implementations and added a common replay in `47d9de7`. The baseline passed r5606 and r5663.
- Added the [project report](reference/01-what-five-compilers-reveal-about-intermediate-representations.md) in `3b45308`.
- Extended the five implementations and raised their test minimums in `6b9ca84`. Added the workload matrix and documented the limits of each result.
- Verified [r5676](sources/gate-r5676.txt), recorded the job durations and pushed the [vault report](https://github.com/go-go-golems/go-go-parc/blob/90501bc6a16725f6f066b49d1a600b4773c6a847/Projects/2026/12/13/PROJECT%20REPORT%20-%20CTK-REPRO-001%20-%20What%20five%20compilers%20reveal%20about%20intermediate%20representations.md) in ae5ca74 and 90501bc.

- Rebased on 30aa102, preserved direct Scheme calls, validated fact rows and made kernels editable in 9e689f1, eb0569a and 6666080. See [review evidence](sources/integration.json).
- Published the integration review in `66485c0` and merged main through PR 118 in `2b309e6`. Checked both routes on the moving heap in timing `r5761`.
