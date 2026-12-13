# Lower bound

The answer is the first position whose value is at least x, or the array length. Equal entries stay on the high side, so a search for 3 lands on the first copy.

**Expected result**  `[1,3,5]`

## Follow lowerBound

At the loop header in IR, identify lo and hi. Follow the two paths after the midpoint test and see which bound each path replaces.

## Try an edit

Change `a[mid] < x` to `a[mid] <= x`. Which of the three answers changes?
