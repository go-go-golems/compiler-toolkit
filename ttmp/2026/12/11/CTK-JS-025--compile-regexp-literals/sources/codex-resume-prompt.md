Continue CTK-JS-025 in this worktree.

Your own counts changed the picture: 48,000 of picomatch's 48,132 regexp calls use patterns constructed at run time, so compiling literals cannot help picomatch. The coordinator's brief was wrong about that. For semver, `/\s+/` (679,380 calls) and `/^[0-9]+$/` (96,654) are literals your slice covers.

1. Do not widen the grammar or add features. The slice stays as committed unless it has a bug.
2. Measure whether it pays, once: instruction counts of semver-many without and with the slice (one build each, one after the other), and the share of the total spent in regexp matching, regexp compilation and the split/replace machinery around them. Do the share for picomatch-many too, from one build.
3. Decide from those numbers:
   - if semver gains clearly, send one `npm run gate -- checkpoint --base origin/main --suites <only what you reach> --arch x64` and one timing request for semver-many and picomatch-many, with the results written into your ticket;
   - if it does not, say so, recommend dropping the slice, and send nothing.
4. In the report, recommend the next step for picomatch from the measured shares. Compare the simplest options in a paragraph each (for example caching compiled regexps by source and flags, making the word interpreter faster, compiling at run time once code can be installed). Do not build any of them.
