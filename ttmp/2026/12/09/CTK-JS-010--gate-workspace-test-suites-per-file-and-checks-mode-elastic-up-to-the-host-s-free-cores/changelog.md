# Changelog

## 2026-12-09

- Initial workspace created
- Design doc 01 (elastic per-file tests; grants bounded by the host's cores and the job's batches; longest first; job
  keys without scheduling fields; recorded plans by one command; bling's 10 A725 cores).
- d8ea63b: tools/gate/node-tests.ts and the test/<ws> suites per file and checks mode (batch 1, upTo 16); type-check
  beside the tests; scheduler grant bound (redeploy); job-side CPU bound; verdict names failing items; fingerprint
  without jobs/timeout (ctk-inputs/5); bling's cores 0-4, 10-14.
- 401b6c9: recorded plans in test/fixtures/plans.json (`npm run -w tools/gate plans:update`); same-plans retired.
- 299de0a: tools/gate's tests expect 265 in a gated job.
- ea3062a: batch-1 suites listed longest first from the job database (redeploy).
- 8baddd5: tools/gate/package.json declared for the runner (r2997 read it outside its inputs).
