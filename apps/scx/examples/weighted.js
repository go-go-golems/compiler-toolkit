// sched_ext supplies weight 100 for a task with the default weight.
// The chosen slice is in nanoseconds.
function sliceNs(weight) {
  const normal = 100;
  if (weight < normal) return 1_000_000;
  return weight === normal ? 2_000_000 : 4_000_000;
}
