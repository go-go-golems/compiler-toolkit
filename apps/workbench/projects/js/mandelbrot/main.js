function escape(cx, cy, limit) {
  let x = 0
  let y = 0
  let n = 0
  while (n < limit && x * x + y * y <= 4) {
    const next = x * x - y * y + cx
    y = 2 * x * y + cy
    x = next
    n++
  }
  return n
}
return [escape(0, 0, 12), escape(-1, 0, 12),
        escape(1, 0, 12), escape(2, 0, 12)]
