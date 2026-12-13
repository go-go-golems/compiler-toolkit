function dot(a, b) {
  let total = 0
  for (let i = 0; i < a.length; i++) {
    total += a[i] * b[i]
  }
  return total
}
return dot([1, 2, 3], [4, 5, 6])
