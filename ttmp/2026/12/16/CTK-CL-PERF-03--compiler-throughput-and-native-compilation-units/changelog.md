# Changelog

## 2026-12-16

- Initial workspace created

## 2026-12-16

Published the detailed design and implementation guide to reMarkable Cloud. Implementation tasks remain open.

## 2026-12-16

Implemented grouped restoration and partitioned Run leases at 6faa46f and 67469cc. Added a complete saved application, pass replay and edit trace at 4622c43. Focused requests r10613 and r10649 passed both hosts.

## 2026-12-16

Compared 70 workers in r10652 and r10661. Grouping reduced restoration cost in nine of ten pairs. The edited loop plan had no clear advantage. r10674 checked one retained closure and final release on both hosts.

## 2026-12-16

Published the full project report in go-go-parc at fc16e57. Grouped restoration saved a median 104 ms across ten paired orders. Retaining one old closure retains its group. Keep the ordinary pass plan and select groups by measured use and lifetime.
