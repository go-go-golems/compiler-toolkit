#!/usr/bin/env bash
# Run from the repository root. Preserve any links already owned by another request.
set -euo pipefail
client=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
links=()
cleanup() {
  for link in "${links[@]}"; do npm run -s gate -- unlink "$link"; done
}
trap cleanup EXIT
for script in \
  ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts \
  ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate/79-vm-oracle.ts \
  ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/86-conditions.ts \
  ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/87-ansi-recovery.ts \
  ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/83-expansion.ts \
  ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/84-pattern.ts \
  ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/85-places.ts \
  ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts \
  ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/89-stages.ts \
  ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/76-numeric-boundary.ts \
  ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/80-numbers.ts \
  ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/81-real.ts \
  ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/82-complex.ts \
  ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts \
  ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/69-array-integration.ts \
  ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/70-array-storage.ts \
  ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/71-sequences.ts \
  ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/72-ansi-sequences.ts \
  ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/62-ansi-identity.ts \
  ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts \
  ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/64-packages.ts \
  ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/65-hash.ts \
  ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/66-types.ts \
  ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts \
  ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/55-ansi-io.ts \
  ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts \
  ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/57-format.ts \
  ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/58-files.ts \
  ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/59-reader.ts \
  ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/60-stream-reference.ts \
  ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts \
  ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/52-loop.ts \
  ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/53-structures.ts \
  ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/54-list-library.ts \
  ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/42-long.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/42-methods.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/43-objects.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/44-structures.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/45-clients.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/46-documentation.ts \
  ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/47-paired.ts
do
  file=${script##*/}
  link=${file%.ts}.local.ts
  if [[ -L ".gate.d/$link" || -e ".gate.d/$link" ]]; then
    echo "Configuration already present: $link" >&2
    exit 1
  fi
  npm run -s gate -- link "$script"
  links+=("$link")
done
"$client" test --base 9eb47fc --no-supersede --suites cl/vm-oracle,cl/ansi-recovery,cl/recovery,cl/expansion,cl/pattern-oracle,cl/places-oracle,cl/owners,cl/stages,cl/inventory,cl/numeric-boundary,cl/quotients,cl/numbers,cl/real,cl/complex,cl/array-reference,cl/array-integration,cl/array-storage,cl/sequences,cl/ansi-sequences,cl/ansi-identity,cl/identity,cl/packages,cl/hash-tables,cl/types,cl/identity-integration,cl/ansi-io,cl/file-cursor,cl/streams,cl/stream-corpus,cl/format,cl/files,cl/reader,cl/stream-reference,cl/library-roles,cl/module-probe,cl/load-time,cl/library,cl/startup,cl/compiler-calls,cl/loop,cl/struct,cl/struct-generated,cl/list-library,cl/ansi-standard,cl/class-probe,cl/object-types,cl/redirect,cl/object-random,cl/object-protocol,cl/object-load,cl/object-cache,cl/object-workloads,cl/classes,cl/class-transitions,cl/object-print,cl/methods,cl/method-long,cl/ansi-objects,cl/ansi-structure-universe,cl/ansi-class-clients,cl/ansi-documentation,cl/sbcl-counters,cl/sbcl-programs
