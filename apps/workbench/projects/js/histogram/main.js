function counts(word) {
  const table = {}
  for (let i = 0; i < word.length; i++) {
    const letter = word[i]
    table[letter] = (table[letter] ?? 0) + 1
  }
  return [table.a, table.n, table.b]
}
return counts("banana")
