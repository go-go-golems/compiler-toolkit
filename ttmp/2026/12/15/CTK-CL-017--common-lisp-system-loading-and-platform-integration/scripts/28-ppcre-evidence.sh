#!/usr/bin/env bash
# Extract evidence from Gate job logs. CL-PPCRE prints progress dots, so
# show the SBCL record enumeration as well as each group's return value.
set -euo pipefail
cd "$(dirname "$0")/../sources"
echo 'SBCL input enumeration'
grep -E '^job-[0-9]+ INPUT ' 23-packets.txt

echo
echo 'Standalone verbose character sweep on the local VM'
gzip -dc 25-sweep.txt.gz | grep -E '^PASS |^pass  '
gzip -dc 25-sweep-job.txt.gz | grep -E '^Probability is|test-optimized-test-functions :verbose'

echo
echo 'Independent file groups on the local VM'
gzip -dc 28-files.txt.gz | grep -E '^PASS |^pass  '
gzip -dc 28-files-job.txt.gz | grep -E 'cl-ppcre-test::(simple-tests|perl-test)'

echo
echo 'Independent file groups on uu and bling'
gzip -dc 28-separate.txt.gz | grep -E '^PASS |^pass  '
gzip -dc 28-ppcre-*.txt.gz | grep -E '^r8351|cl-ppcre-test::(simple-tests|perl-test|\*tests-to-skip\*)|Running tests in file .*checked|Simple tests from file .*checked|Post-load native invocations'
