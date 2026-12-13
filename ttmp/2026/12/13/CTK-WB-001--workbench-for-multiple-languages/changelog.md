# Changelog

## 2026-12-13

- Initial workspace created

- Added [Adding JavaScript to the existing workbench](design-doc/01-adding-javascript-to-the-existing-workbench.md) and linked the [roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench.

## 2026-12-13

Added an offline JS workbench, shared toolkit traces, a pinned IR diff and compiler-owned execution targets. See the [implementation diary](log/02-workbench-implementation-diary.md).

## 2026-12-13

Both offline and served Chromium smoke runs passed. The standalone JS page is 332,397 bytes. Gate request r4866 passed 20 app and 14 shell tests in both modes. Generated controls await CTK-API-001.

## 2026-12-13

Generated source and optimization controls, JS pass traces and contextual help verified in the worker, captures and Chromium.
