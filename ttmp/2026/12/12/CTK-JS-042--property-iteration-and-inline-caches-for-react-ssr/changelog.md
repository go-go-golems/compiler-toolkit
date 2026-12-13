# Changelog

## 2026-12-12

- Initial workspace created

## 2026-12-12

6441dfd matched the native load sites to two TurboFan graphs. The private-map experiment then removed 19,840,603 instructions in six renders.

## 2026-12-12

1335f57 retained the isolated pilot and Node example. The guide now covers the cache, unified iteration region, five passes, API references and evaluation plan.

## 2026-12-12

9ba495f completed the guide. reMarkable confirmed cloud delivery to /ai/2026/12/12/CTK-JS-042. Production changes remain open.

## 2026-12-12

Implemented the private builtin map and tested live changes. The production run matched Node with 11 .call miss entries.

## 2026-12-12

c50428d installed the cache change. Unified region selection preserved measured work and the Node result.

## 2026-12-12

dede324 unified iteration selection. Guarded ownership removed 4,866,694 instructions while preserving observable method lookup.

## 2026-12-12

3f63208 guarded ownership. Passing positions to data-only reads kept the hot loop optimized and matched Node.

## 2026-12-12

a5c4646 delivered terminal position forwarding. The new saved-map snapshot avoided 18,396 receiver arrays in the six-render run.

## 2026-12-12

a5966c4 introduced dense map snapshots. Sharing validated descriptor details across safe paths enabled direct LoadField calls.

## 2026-12-12

d35f7ab shared field proofs. The saved map now specializes the descriptor check with the ordinary checked path on a mismatch.

## 2026-12-12

4c5da8d completed the layout specialization. Verified a 14.99% total instruction reduction and isolated guard reuse with one controlled run. See design-doc/02 for retained changes and review guidance.

## 2026-12-12

Complete on the local branch. All ticket tasks checked. Focused native tests and the JavaScript type check passed. Scheduled timing and coordinator gates remain separate.
