function inc(x) { return x + 1 }
function double(x) { return x * 2 }
function applyTwice(f, x) {
  return f(f(x))
}
return [applyTwice(inc, 3), applyTwice(double, 3)]
