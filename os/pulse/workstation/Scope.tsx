import { paintFrame, waveform } from './frame'
import { useEffect, useRef } from 'react'
import { observeStream } from './runtime'
export function Scope({ owner, service = 'synth', program = waveform }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!,
      g = c.getContext('2d')!
    const draw = ({ samples, rate, bytes, blocks, error }) => {
      g.fillStyle = '#17222b'
      g.fillRect(0, 0, c.width, c.height)
      g.fillStyle = '#30404b'
      for (let x = 0; x < c.width; x += c.width / 16)
        g.fillRect(x, 0, 1, c.height)
      g.fillRect(0, c.height / 2, c.width, 1)
      const peak = samples.reduce((n, x) => Math.max(n, Math.abs(x)), 0)
      try {
        paintFrame(g, program, { samples })
      } catch (e) {
        g.fillStyle = '#fff'
        g.fillText(String(e), 10, 22)
        return
      }
      g.fillStyle = '#e1ebf0'
      g.font = '12px monospace'
      g.fillText(
        error ||
          (rate
            ? 'OUT   ' +
              rate +
              ' Hz    PEAK ' +
              peak.toFixed(3) +
              '    ' +
              bytes +
              ' B WASM    BLOCKS ' +
              blocks
            : 'OUT   /   IDLE'),
        12,
        18,
      )
    }
    draw({
      samples: Array(128).fill(0),
      rate: 0,
      error: '',
      bytes: 0,
      blocks: 0,
    })
    return observeStream(owner, service, 'scope', draw, console.error)
  }, [owner, service, program])
  return <canvas className="scope" ref={ref} width={800} height={126} />
}
