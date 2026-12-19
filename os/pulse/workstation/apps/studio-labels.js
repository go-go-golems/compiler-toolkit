export const caption = 'Project files'
export const builder = 'app.js'
export const help = [
  [
    'debug',
    'Chain .debug() on app(...) to record function statements and step async handlers in Inspector.',
  ],
  [
    'app',
    'Create a PatchSDK application. Chain window, require, react and build.',
  ],
  [
    'service',
    'app(id).service(name, {entry, files, methods}) exposes named module functions. Declare client rights on service:name.',
  ],
  ['files', 'Project modules for .react("main", {entry, files}).'],
  ['call', 'os.call(alias, method, payload) returns a promise.'],
  ['watch', 'os.watch(alias, method, notify) returns a disposer.'],
  ['program', 'os.program(name) reads a packaged resource.'],
  ['Scope', 'Canvas for the current owner’s audio stream.'],
  ['Canvas', 'Graphics surface owned by this window.'],
  ['useFiles', 'Import from patchos/ui to observe the granted directory.'],
  ['useCloseGuard', 'os.useCloseGuard({dirty, saving, discard})'],
  ['Code', 'A listing or YAML view from patchos/ui.'],
  ['useState', 'React state and an update function.'],
  ['useEffect', 'Run a React effect and optionally return cleanup.'],
]
