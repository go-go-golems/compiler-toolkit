# Changelog

## 2026-12-14

- Initial workspace created

## 2026-12-14

Documented a shared image DAG, scheduled storage and native lowering with measured baseline work.

## 2026-12-14

Implemented named stage analysis, shared rolling schedules, native Mid loops and host transfers. Focused request r6007 passed 13 items after corrections in 9abdcf6 and 9aec376.

Measured the integrated workloads in `r6005` and `r6011`, updated Gate minimums in `a6cc069` and submitted checkpoint `r6013`. See the [ticket index](index.md) for the paired observations.

Recorded the [joint checkpoint](sources/gate-r6013.txt) after the paired measurements in `1d95562`. Both workspaces passed on x64 and Arm64.
