# Changelog

## 2026-12-11

- Initial workspace created
- Cause found (two lowering gaps after CTK-JS-018's R1/R1e), fixed in apps/js (ics.ts, tjs.ts, whole.ts), test
  inplace.test.ts; design doc 01; checkpoint r4370 and timing js021-after sent
- Timing r4384: navier-stokes and nbody recover; crypto's profiled builds regress (design doc §7)
- Checkpoint r4505 cancelled unfinished (804 of 927 passed, 0 failed); the final verdict comes from the integration run
- crypto's regression fixed (5c15b73): loads that never saw a double no longer return into the loop from a boxing path
