# Changelog

## 2026-12-12

- Initial workspace created

## 2026-12-12

Profiled the guarded renderer at 799cca3. Two own-key queries per loop consumed 10.74% of instructions.

## 2026-12-12

Remember empty prototype names until a shape change, guard indexed storage, and fill the receiver list from descriptors. The checked Node differential passed.

## 2026-12-12

Implemented in 25c3b40 after profiling in 799cca3 and 17a29ec. The matched profile shows one dictionary sort and 11.51% fewer instructions. Scheduled comparisons r4714 and r4717 show 11.47% less execution time. All outputs matched Node.
