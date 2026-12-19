class PulseProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: { module, id, controls, initial, values } }) {
    super()
    try {
      if (
        !(module instanceof WebAssembly.Module) ||
        WebAssembly.Module.imports(module).length
      )
        throw Error('Unexpected module')
      const { memory, process } = new WebAssembly.Instance(module, {}).exports
      if (
        !(memory instanceof WebAssembly.Memory) ||
        memory.buffer.byteLength !== 65536 ||
        typeof process !== 'function'
      )
        throw Error('Invalid Pulse ABI')
      this.run = process
      this.mem = new Float32Array(memory.buffer)
      this.input = this.mem.subarray(0, 128)
      this.output = this.mem.subarray(128, 256)
      this.stats = { type: 'stats', blocks: 0, clips: 0, invalid: 0, traps: 0 }
      for (const slot of initial) {
        const view =
          slot.type === 'u32' ? new Uint32Array(memory.buffer) : this.mem
        view[slot.base / 4] = slot.value
      }
      this.slots = controls.filter((c) => c.base != null)
      const set = (name, value) => {
        const c = this.slots.find((x) => x.name === name)
        if (c && Number.isFinite(value) && value >= c.min && value <= c.max)
          c.value = value
      }
      this.slots.forEach((c) => set(c.name, values[c.name]))
      this.port.onmessage = ({ data }) => {
        if (data.id !== id) return
        if (data.type === 'set') set(data.name, data.value)
        if (data.type === 'stats') this.port.postMessage(this.stats)
      }
      this.port.postMessage({ type: 'ready' })
    } catch (e) {
      this.run = null
      this.port.postMessage({ type: 'error', error: String(e) })
    }
  }
  process(inputs, outputs) {
    const src = inputs[0]?.[0],
      dst = outputs[0]?.[0]
    if (!dst) return true
    if (!this.run || dst.length !== 128 || (src && src.length !== 128)) {
      dst.fill(0)
      return true
    }
    if (src) this.input.set(src)
    else this.input.fill(0)
    this.output.fill(0)
    for (let i = 0; i < this.slots.length; i++) {
      const c = this.slots[i]
      this.mem[c.base / 4] = c.value
    }
    try {
      this.run()
      this.stats.blocks++
      for (let i = 0; i < 128; i++) {
        const x = this.output[i]
        if (!Number.isFinite(x)) {
          this.stats.invalid++
          dst[i] = 0
        } else {
          if (Math.abs(x) > 1) this.stats.clips++
          dst[i] = Math.max(-1, Math.min(1, x))
        }
      }
    } catch {
      this.stats.traps++
      this.run = null
      dst.fill(0)
      this.port.postMessage(this.stats)
      this.port.postMessage({ type: 'error', error: 'processor trapped' })
    }
    return true
  }
}
registerProcessor('pulse', PulseProcessor)
