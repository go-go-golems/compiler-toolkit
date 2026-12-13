function counter(start) {
  let value = start
  return function next() {
    value = value + 1
    return value
  }
}
const a = counter(10)
const b = counter(100)
return [a(), a(), b(), a()]
