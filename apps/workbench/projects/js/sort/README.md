# Insertion sort

At the start of each outer iteration the prefix before i is sorted. The inner loop makes a hole for key by sliding larger elements right.

**Expected result**  `[1,2,2,5,8]`

## Follow sort

Find both back edges in CFG. Follow the test of j to the array load it guards. In Ign find where key stays live across the inner loop.

## Try an edit

Switch `> key` to `< key`. Which other comparison must stay unchanged to protect the array access?
