## CTK-GRAPHICS

**Purpose:** compile the trusted Noise catalog into JavaScript that recomputes only values affected by changed inputs.

**Normal trace:** Clunk’s sampled line gets a level-dependent offset; placement adds the band origin; generated code reuses the offset when only placement changes.

**Failure:** level crosses `0.03`, changing which strokes exist. Coordinate-only updates can leave old conditional ink visible unless both the ordered draw list and cached layer are invalidated.

**Need to guess:** which details are implemented versus proposed. `drawing(source)`, `stages()`, and the graph examples read as API documentation, but the text later calls them “proposed” and “proposed build-time.” Site identity, dependency-set representation, and the generated-code contract are not concrete enough to implement consistently.

**Boundary problem:** CTK is said to own the frontend and JavaScript check, yet this guide also prescribes service validation, GPU storage lifetime, accepted-state rules, and shader generation owned by other tickets. It is unclear where the IR ends and renderer integration begins.

**Unproven:** dependency tracking is demonstrated in a toy graph, but browser overhead and drawing benefit are not measured. The Clunk four-point fixture proves translation only, not stroke, pen, or pixel correctness. “Moving only the band origin can leave…” is a possibility, not a measured result.
