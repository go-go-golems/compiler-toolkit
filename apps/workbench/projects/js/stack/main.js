function evaluate(program) {
  const stack = []
  let top = 0
  for (let i = 0; i < program.length; i++) {
    const token = program[i]
    if (token === "+" || token === "*") {
      const b = stack[--top]
      const a = stack[--top]
      stack[top++] = token === "+" ? a + b : a * b
    } else {
      stack[top++] = token
    }
  }
  return stack[0]
}
return evaluate([2, 3, "+", 7, "*"])
