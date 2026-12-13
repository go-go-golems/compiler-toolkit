function sumTokens(text) {
  let sum = 0
  let value = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c >= 48 && c <= 57) {
      value = value * 10 + c - 48
    } else {
      sum += value
      value = 0
    }
  }
  return sum + value
}
return sumTokens("12, 7;83")
