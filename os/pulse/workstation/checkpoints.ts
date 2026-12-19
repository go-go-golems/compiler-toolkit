import { parse } from 'acorn'

// Insert statements before executable lines in the direct function body.
// Preserve line numbers for both the original JSX and the CTK position table.
// Never split an expression, loop, try region, or directive prologue.
export function checkpoints(code: string, file: string, module: boolean) {
  const tree = parse(code, {
    ecmaVersion: 'latest',
    sourceType: module ? 'module' : 'script',
    locations: true,
  })
  const edits = new Map<number, string>()
  function visit(node: any, parent?: any) {
    if (!node || typeof node.type !== 'string') return
    if (
      [
        'FunctionDeclaration',
        'FunctionExpression',
        'ArrowFunctionExpression',
      ].includes(node.type) &&
      node.body.type === 'BlockStatement' &&
      !node.generator
    ) {
      const name =
        node.id?.name ?? parent?.id?.name ?? parent?.key?.name ?? 'callback'
      const locals = new Set<string>()
      const bind = (p: any) => {
        if (p.type === 'Identifier') locals.add(p.name)
        if (p.type === 'ObjectPattern')
          for (const prop of p.properties) bind(prop.value ?? prop)
        if (p.type === 'ArrayPattern')
          for (const item of p.elements) if (item) bind(item)
        if (p.type === 'AssignmentPattern') bind(p.left)
        if (p.type === 'RestElement') bind(p.argument)
      }
      node.params.forEach(bind)
      let last = 0
      for (const stmt of node.body.body) {
        const line = stmt.loc.start.line
        if (
          stmt.directive ||
          stmt.type === 'FunctionDeclaration' ||
          stmt.type === 'EmptyStatement'
        )
          continue
        if (line !== last) {
          const meta = JSON.stringify([file, line, name, !!node.async])
          const call =
            '__patchTrace.hit(' + meta + ',{' + [...locals].join(',') + '})'
          edits.set(
            stmt.start,
            ';if(__patchTrace.enabled)' +
              (node.async ? 'await ' : '') +
              call +
              ';',
          )
          last = line
        }
        if (stmt.type === 'VariableDeclaration')
          for (const d of stmt.declarations) bind(d.id)
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) for (const v of child) visit(v, node)
      else visit(child, node)
    }
  }
  visit(tree)
  let out = '',
    start = 0
  for (const [pos, edit] of [...edits].sort(([a], [b]) => a - b)) {
    out += code.slice(start, pos) + edit
    start = pos
  }
  return out + code.slice(start)
}
