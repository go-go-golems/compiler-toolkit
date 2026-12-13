const viewer = { tag(parts, x) { return { parts, x, receiver: this === viewer } } }
const show = x => viewer.tag`row\n${x}`
const a = show(1), b = show(2)
const c = viewer.tag`row\n${3}`
console.log(a.receiver, a.parts === b.parts, a.parts === c.parts,
  Object.isFrozen(a.parts), Object.isFrozen(a.parts.raw), a.parts.raw[0] === "row\\n", b.x)
const invalid = viewer.tag`\unicode`
console.log(invalid.parts[0] === undefined, invalid.parts.raw[0])
