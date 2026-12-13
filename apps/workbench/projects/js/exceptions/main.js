function fetchValue(ok) {
  if (!ok) throw 41
  return 6
}
function lookup(ok) {
  let result
  try {
    result = fetchValue(ok)
  } catch (e) {
    result = e
  } finally {
    result = result + 1
  }
  return result
}
return [lookup(true), lookup(false)]
