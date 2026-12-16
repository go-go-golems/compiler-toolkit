import { useEffect, useRef } from 'react'
export function Surface({ rack }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    rack.draw = ({ shape, points, color }) => {
      ctx.clearRect(0, 0, 640, 160)
      ctx.fillStyle = ctx.strokeStyle = color
      ctx.lineWidth = 2
      ctx.beginPath()
      for (const [x, y] of points) {
        if (shape === 'line') ctx.lineTo(x, y)
        else ctx.fillRect(x, 150, 6, y - 150)
      }
      ctx.stroke()
    }
    return () => {
      rack.draw = () => {}
    }
  }, [rack])
  return (
    <canvas
      style={{ width: '100%', display: 'block' }}
      aria-label="Audio scope"
      width="640"
      height="160"
      ref={ref}
    />
  )
}
