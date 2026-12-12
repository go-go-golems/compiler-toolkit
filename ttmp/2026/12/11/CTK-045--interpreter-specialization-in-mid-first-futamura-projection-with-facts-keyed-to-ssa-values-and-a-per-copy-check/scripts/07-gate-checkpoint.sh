#!/usr/bin/env bash
# CTK-045: the one narrowed native checkpoint (the user: "minimize testing to what is exactly necessary"): the tests of
# packages/mid and apps/c, their type-checks, spec native, the C corpora, bench checksums, and the real-world programs
# (kept because packages/mid changed). Run from the worktree root. Base: the commit the branch started from.
set -euo pipefail
npm run -s gate -- checkpoint --base 8be63b2 \
  --suites "test/packages/mid,test/apps/c,typecheck/packages/mid,typecheck/apps/c,spec/native,corpus/c-testsuite,corpus/torture,libc-test,bench,realworld/*" "$@"
