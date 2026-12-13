function clamp(x, lo, hi) {
  if (x < lo) return lo
  if (x > hi) return hi
  return x
}
return [clamp(-3, 0, 10), clamp(7, 0, 10), clamp(14, 0, 10)]
