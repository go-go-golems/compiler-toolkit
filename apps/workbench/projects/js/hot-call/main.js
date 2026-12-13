function twice(x) {
  return x + x
}

function sum(n) {
  let result = 0
  for (let i = 0; i < n; i++) result += twice(i)
  return result
}

return sum(10)
