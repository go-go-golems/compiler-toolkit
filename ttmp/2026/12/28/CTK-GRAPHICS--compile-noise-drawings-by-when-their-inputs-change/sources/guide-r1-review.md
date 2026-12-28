# CTK-GRAPHICS guide, revision 1, local newcomer self-review

I can follow the nine points and why moving the figure leaves the local
translation alone. The host calculation runs today. A dependency listing
and a trusted graphics lowering still need implementation.

- “At half volume” suggests the loudspeaker volume controls the stroke.
  Use the band level and explicitly distinguish it from the master control.
- “a set of input identities” explains the analysis but not the generated
  update test. Add a concrete previous and next input example, including
  how a changed branch removes prior draws.
- “first milestone” should name the field that stays unchanged while
  the pen changes. Explain the division between generated fixed data and
  the remaining CPU path, including how to inspect a wrong result.
- Check the actual line y = 34 in the catalog and the three values in
  sources/graph.txt. No measured graphics gain follows from the host graph.
