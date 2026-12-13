export function settle(post, entries) {
  let accepted = 0
  for (let i = 0; i < entries.length; i++) {
    if (post(entries[i])) accepted++
  }
  return accepted
}
