// Shared by the Pulse and workstation eval workers. Each host owns its draft.
export function textDraft(read: () => string, write: (text: string) => void) {
  return {
    read,
    lines: (first = 1, last = Infinity) =>
      read()
        .split('\n')
        .slice(first - 1, last)
        .join('\n'),
    grep: (pattern: string | RegExp) =>
      read()
        .split('\n')
        .flatMap((text, i) =>
          text.match(pattern) ? [{ line: i + 1, text }] : [],
        ),
    write(text: string) {
      if (typeof text !== 'string') throw Error('Expected source text')
      write(text)
      return this
    },
    map(fn) {
      return this.write(fn(read()))
    },
    edit(find: string, replacement: string) {
      const source = read()
      if (!find || source.split(find).length !== 2)
        throw Error('Match unique text including surrounding lines.')
      if (typeof replacement !== 'string')
        throw Error('Expected replacement text')
      return this.write(source.replace(find, () => replacement))
    },
  }
}

export function queryRows(rows: any[], query: (rows: any[]) => any) {
  return {
    where: (fn) => query(rows.filter(fn)),
    list: (fn = (x) => x) => rows.map(fn),
    first: () => rows[0],
  }
}

// A single review span, including any unchanged lines between separate edits.
export function lineChange(oldText: string, newText: string) {
  const before = oldText.split('\n'),
    after = newText.split('\n')
  let a = 0,
    b = 0
  while (a < before.length && before[a] === after[a]) a++
  while (
    b < Math.min(before.length, after.length) - a &&
    before.at(-b - 1) === after.at(-b - 1)
  )
    b++
  return {
    line: a + 1,
    before: before.slice(a, before.length - b),
    after: after.slice(a, after.length - b),
  }
}
