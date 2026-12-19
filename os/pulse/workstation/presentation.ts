import { evaluate, instance } from './runtime'
import { policy, requireThat as check } from '../os/kernel'

// One interpreter and one set of current event bindings per mounted model.
export function mountModel({ bundle, model, input }, api, publish) {
  const bindings = new Map<string, any>()
  const tabs = new Map<string, string>()
  let revision = 0,
    diagnostic = '',
    live = true
  const host = instance(
    bundle,
    model,
    api,
    () => present(),
    (e) => {
      diagnostic = e
      present()
    },
    input,
  )
  function present() {
    if (!live) return
    const widgets: any[] = []
    bindings.clear()
    function walk(n, env, parent = ''): any {
      if (!n) return null
      check(--env.fuel.left >= 0, 'View work exceeded')
      const { kind, key, options: p, events, children } = n
      if (evaluate(p.hidden, env)) return null
      const path = parent + '/' + encodeURIComponent(key)
      const value = evaluate(n.value, env)
      const disabled = !!evaluate(p.disabled, env)
      const active = kind === 'button' ? !!evaluate(p.active, env) : undefined
      const handlers = Object.fromEntries(
        Object.entries<any>(events).map(([k, v]) => [k, v.handler]),
      )
      if (!disabled && (Object.keys(events).length || kind === 'tabs'))
        bindings.set(path, { env, events, kind, children })
      widgets.push({
        path,
        kind,
        value:
          kind === 'surface'
            ? value?.name
            : kind === 'list'
              ? value?.length
              : (value ?? undefined),
        active,
        disabled: disabled || undefined,
        bindings: Object.keys(events).length ? handlers : undefined,
      })
      if (kind === 'when') return walk(children[value ? 0 : 1], env, path)
      const node: any = {
        path,
        kind,
        key,
        value,
        active,
        events: handlers,
        options: { ...p, disabled },
        children: [],
      }
      if (kind === 'list') {
        check(
          Array.isArray(value) &&
            value.length <= p.max &&
            new Set(value.map((x) => String(x[p.keyBy]))).size === value.length,
          'Invalid list',
        )
        node.value = null
        node.children = value.map((x, i) => {
          const id = x[p.keyBy]
          return {
            key: id,
            child: walk(
              children[0],
              { ...env, ['item' + p.depth]: x, ['index' + p.depth]: i },
              path + '[' + encodeURIComponent(id) + ']',
            ),
          }
        })
      } else if (kind === 'tabs') {
        node.options.keys = children.map((c) => c.key)
        node.children = [
          walk(
            children.find((c) => c.key === tabs.get(path)) ?? children[0],
            env,
            path,
          ),
        ]
      } else node.children = children.map((c) => walk(c, env, path))
      return node
    }
    const tree = walk(host.root, host.env)
    publish({
      tree,
      revision: ++revision,
      widgets,
      state: host.env.state,
      transition: host.transition,
      error: diagnostic,
    })
  }
  present()
  if (model.handlers.some((h) => h.name === 'mount')) host.turn('mount')
  return {
    signal(handler, value) {
      host.turn(handler, value)
    },
    event({ path, name, event }, parent) {
      const binding = bindings.get(path)
      check(binding, 'Widget closed or disabled')
      diagnostic = ''
      const { events, env, kind, children } = binding
      if (kind === 'tabs' && name === 'change') {
        check(
          children.some((c) => c.key === event.key),
          'Unknown tab',
        )
        tabs.set(path, event.key)
        if (!Object.hasOwn(events, name)) {
          present()
          return revision
        }
      }
      check(Object.hasOwn(events, name), 'Unbound event')
      const { handler, payload } = events[name]
      host.turn(
        handler,
        payload === undefined
          ? event
          : evaluate(payload, { ...env, event, fuel: { left: policy.work } }),
        parent,
      )
      return revision
    },
    close() {
      live = false
      bindings.clear()
      host.close()
    },
  }
}
