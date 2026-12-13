const events = []
async function* updates() {
  try { yield 1; yield 2 }
  finally { await 0; events.push("closed") }
}
for await (const n of updates()) {
  events.push(n)
  break
}
events.push("after")
for await (const n of [Promise.resolve(3)]) events.push(n)
console.log(events.join(" "))
