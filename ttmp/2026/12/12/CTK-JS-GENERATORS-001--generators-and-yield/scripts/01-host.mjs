function* notes() {
  try {
    const step = yield 60
    yield 60 + step
  } finally {
    yield "cleanup"
  }
}
const it = notes()
for (const result of [it.next(), it.next(7), it.return(9), it.next()])
  console.log(result.value, result.done)
