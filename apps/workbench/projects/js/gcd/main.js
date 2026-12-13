function gcd(a, b) {
  while (b !== 0) {
    const r = a % b
    a = b
    b = r
  }
  return a
}
return gcd(1071, 462)
