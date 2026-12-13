// Standalone host experiment. No CTK import. Mimic the synchronous return
// boundary of Module.run to measure observable ordering, not execution time.
const native = async function (p, log) {
  log.push("start")
  try {
    const v = await p
    log.push("value")
    return this.base + v
  } catch (err) {
    log.push("catch " + err)
    return this.base
  } finally {
    log.push("cleanup")
    await 0
    log.push("clean")
  }
}

function step(frame, p, log) {
  switch (frame.pc) {
    case "entry":
      log.push("start")
      frame.pc = "input"
      return p
    case "input":
      if (frame.failed) {
        log.push("catch " + frame.value)
        frame.result = frame.base
      } else {
        log.push("value")
        frame.result = frame.base + frame.value
      }
      log.push("cleanup")
      frame.pc = "finally"
      return 0
    case "finally":
      log.push("clean")
      frame.pc = "done"
      return frame.result
  }
}

const driven = async function (p, log) {
  const frame = { pc: "entry", base: this.base }
  for (;;) {
    const x = step(frame, p, log)
    if (frame.pc === "done") return x
    try {
      frame.value = await x
      frame.failed = false
    } catch (e) {
      frame.value = e
      frame.failed = true
    }
  }
}

async function observe(fn, makeInput) {
  const log = []
  const result = fn.call({base: 10}, makeInput(), log)
  log.push("caller")
  queueMicrotask(() => log.push("tick"))
  log.push("result " + await result)
  return log.join(" / ")
}

const inputs = {
  value: () => 2,
  resolved: () => Promise.resolve(2),
  rejected: () => Promise.reject("E"),
  thenable: () => ({ then(resolve) { resolve(2) } })
}
for (const [kind, make] of Object.entries(inputs)) {
  const a = await observe(native, make)
  const b = await observe(driven, make)
  console.log(kind, a === b ? "match" : "diff", a)
  if (a !== b) console.log("driven", b)
}
const trace = []
async function transfer(wait) {
  try {
    const p = Promise.reject("reason")
    return wait ? await p : p
  } catch (e) {
    return "caught " + e
  } finally {
    trace.push("finally")
  }
}
for (const wait of [false, true]) {
  trace.length = 0
  await transfer(wait).then(v => trace.push(v), e => trace.push("escaped " + e))
  console.log(wait ? "return await" : "return", trace.join(" / "))
}
