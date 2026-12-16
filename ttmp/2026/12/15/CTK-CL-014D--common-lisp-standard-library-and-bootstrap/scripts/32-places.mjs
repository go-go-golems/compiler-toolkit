// These six files in the pinned archive have top-level forms at column
// zero. Preserve declaration order, including an expander closed over a
// lexical binding. None of the chapter loaders or registrations is run.
const path = name => 'data-and-control-flow/' + name + '.lsp'
export const extraSources = ['places', 'defsetf', 'define-setf-expander', 'function', 'functionp', 'fboundp'].map(path)

export function setup({ id, sources, helpers, add }) {
  function install(file, name, accepts) {
    const source = sources.get(path(file))
    const declarations = source.split(/\n(?=\()/)
      .map(part => part.replace(/;[^\n]*/g, '').trim())
      .filter(form => /^\((defun|defmacro|defsetf|defparameter|let|ignore-errors|report-and-ignore-errors)\s/.test(form))
      .filter(accepts)
    if (!declarations.length) throw Error('missing place fixture ' + name)
    // REPORT-AND-IGNORE-ERRORS only reports a failed definition to
    // the upstream harness. Evaluate its single DEFUN here and let
    // failures propagate to the driver's setup outcome.
    const forms = declarations.map(form => {
      if (!form.startsWith('(report-and-ignore-errors')) return form
      const writer = form.match(/^\(report-and-ignore-errors\s+(\(defun \(setf [\s\S]*\))\)$/)
      if (!writer) throw Error('unexpected writer fixture ' + name)
      return writer[1]
    })
    helpers.set(name, forms.join('\n'))
    add(name)
  }

  if (/^SETF-(EXPANDER\.1|MACRO\.[123])$/.test(id)) {
    // The 7b macro expands into 7. In 7a the explicit writer overrides
    // the macro for assignment and updates a dynamically bound variable.
    const accessor = { 'SETF-EXPANDER.1': '6', 'SETF-MACRO.1': '7', 'SETF-MACRO.2': '7a', 'SETF-MACRO.3': '7b' }[id]
    install('places', 'accessor-5-1-2-' + accessor, form => {
      const key = form.match(/accessor-5-1-2-(6|7[ab]?)/)?.[1]
      return key === accessor || accessor === '7b' && key === '7'
    })
  }
  const setter = id.match(/^DEFSETF\.([1-6])[ABC]?$/)
  if (setter) {
    const key = 'defsetf.' + setter[1]
    install('defsetf', key, form => form.includes(key + '-'))
  }
  if (/^DEFINE-SETF-EXPANDER\.[1-5]$/.test(id)) {
    const accessor = id.endsWith('.5') ? 'my-assoc' : 'my-car'
    install('define-setf-expander', accessor, form => form.includes(accessor + ' '))
  }
  const direct = {
    'FUNCTION.7': ['function', 'function-7-accessor'],
    'FUNCTIONP.7': ['functionp', 'functionp-7-accessor'],
    'FBOUNDP.5': ['fboundp', 'fboundp-5-fn'],
    'FBOUNDP.6': ['fboundp', 'fboundp-6-accessor'],
  }[id]
  if (direct) install(...direct, form => form.includes(direct[1]))
}
