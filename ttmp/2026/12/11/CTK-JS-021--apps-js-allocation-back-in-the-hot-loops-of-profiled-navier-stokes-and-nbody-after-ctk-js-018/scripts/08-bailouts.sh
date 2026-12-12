#!/usr/bin/env bash
# 08-bailouts.sh TREE OUT — diary step 2: nbody's profiled build with --count-bailouts (each guard's failures at exit).
# Result on 08bafb2: one bailout in the whole run (`bailout #d80fb3b42a47@43 check_maps x1`).
set -euo pipefail
nb=$2/after/js/nbody-2000
cd "$1" && node --conditions=ctk-source --stack-size=4000 apps/js/src/cli.ts run "$nb.listing" --whole --profile "$nb.profile.json" --count-bailouts 2>&1 | tail -20
