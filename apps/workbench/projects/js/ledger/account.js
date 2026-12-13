export function account(opening) {
  let balance = opening
  return function post(amount) {
    if (balance + amount < 0) return false
    balance += amount
    return true
  }
}
