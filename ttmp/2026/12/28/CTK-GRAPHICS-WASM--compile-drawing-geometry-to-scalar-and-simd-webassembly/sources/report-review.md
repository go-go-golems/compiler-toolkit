**Worked examples and failures**

Doc 1 (SIMD) traces a clean synthetic case (input 1,2,3,4 → duplicate 1,1,3,3) but never states the failed assertion it asks readers to predict. "dy=0" conflicts with the later level-0.5 example shifting y by 6.5; say the SIMD test is synthetic and separate. The padded-lane/predicate mechanism (ten processed, nine published) is asserted, not shown. "ctk-source condition," "knob," and "generation 26" are undefined.

Doc 2 (vertex program) works the shear correctly (11,4 vs 3,10), but the matrix convention is never named: it uses row-vector rows `[a,c,tx,0]`, while "apply to (3,4)" normally suggests a column vector. State the convention explicitly. The failure sentence is wrong: with translation 806.5 and local y 40.5, result 847 (`806.5+40.5`) is *correct*; a duplicated displacement would give 887.5. Fix the arithmetic and identify which quantity is duplicated. Define "allocation generation," "edit revision," "resident line," "mesh identity." The `ends` field (`247,34,247,86`) and half-level first point (247,40.5) need one worked derivation tying `ln` midpoint, level, and sign of the shift.

Doc 3 (25 fps) computes 156/6.209363 = 25.12 correctly. Its failure account honestly concedes it cannot link the dialog to `simple_thread.cc:59`, but "checks whether creating a thread succeeded" is presented as fact without a source reference. The causal boundary is the real lesson; label the Chromium check as unverified.

**Contradictions**

- Doc 1 batch timings: Direct 181.1/186.6, Scalar 110.5/140.4, Paired 280.6/156.0. Doc 3 (and Doc 2) say 113.3/144.1 and 284.8/159.2 for "the same" 135-pose batch. Reconcile by stating exactly what extra cost (packing?) is included, or give both separately.
- Doc 2 says scalar "won both decisions"; Doc 3 shows paired fastest live (25.12 fps). State clearly that fixed-batch CPU measurements and live playback are different evidence.
- "Summed across threads" 28.21 ms is not a critical-path budget; explain why the sum is meaningful.

**Missing definitions / teaching gaps**

Undefined or underdefined: lane, broadcast vs vector load, knob, premultiplied colour, triangle fan, fragment shader, `seen`, epoch, miss counter, Fluid mode, Hush, "trio." No reader-facing run instructions: scripts (`02-build.mjs`, `09-mixed.py`, `06-summary.py`) lack prerequisites, and "before 09-mixed.py" assumes hidden setup. Add a short glossary and a one-command reproduction path per doc.

**Concrete revisions**

1. Doc 1: mark experiment synthetic; define lane/knob/padding; supply the expected failing assertion; clarify timing-table basis.
2. Doc 2: correct 847 (and give 887.5 for duplication); name row-vector convention; derive 40.5; define identity/generation terms.
3. Doc 3: reconcile timings with Doc 1; cite Chromium line; define counters; separate fixed-batch vs live conclusions; annotate summed thread time.

<summary>
This turn: Reviewed three linked reports for newcomer gaps, contradictions, and missing definitions, and proposed concrete revisions under 420 words.
Session so far: First prompt; no files or repo commands touched.
Issues: Doc 2's 847 "duplicated displacement" claim appears arithmetically incorrect (847 is the correct sum); Doc 1 vs Doc 3 batch timings differ (181.1/186.6 vs 113.3/144.1); undefined terms and missing run prerequisites across all three.
Next steps: Confirm timing discrepancy basis and fix the 847 worked example, then add glossary/reproduction notes if the user wants edits.
</summary>

## Local disposition

The review correctly flagged different timing boundaries. Added
the actual sums and explained the fixed and live workloads.
Defined the row layout, coefficients, lifetime and padding. Checked
the disputed arithmetic against the programmed level and origin.
The proposed 887.5 is incorrect. The shift is 6.5, applied once
in 840.5 and twice in 847. The Chromium source was checked in the
build tree, so the report now cites sources/thread.txt.
