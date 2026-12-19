import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Eraser } from 'lucide-react'

/** Finger / stylus signature on a canvas. `ref.current.toDataURL()` gives a small PNG; `ref.current.isEmpty()`. */
export const SignaturePad = forwardRef(function SignaturePad({ onChange }, ref) {
  const canvasRef = useRef(null)
  const drawing = useRef(false)
  const last = useRef(null)
  const [empty, setEmpty] = useState(true)

  useEffect(() => {
    const canvas = canvasRef.current
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const rect = canvas.getBoundingClientRect()
    canvas.width = Math.round(rect.width * ratio)
    canvas.height = Math.round(rect.height * ratio)
    const ctx = canvas.getContext('2d')
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#173D2D'
  }, [])

  const point = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e) => {
    e.preventDefault()
    canvasRef.current.setPointerCapture?.(e.pointerId)
    drawing.current = true
    last.current = point(e)
  }
  const move = (e) => {
    if (!drawing.current) return
    e.preventDefault()
    const ctx = canvasRef.current.getContext('2d')
    const p = point(e)
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke()
    last.current = p
    if (empty) { setEmpty(false); onChange?.(false) }
  }
  const up = () => { drawing.current = false }
  const clear = () => {
    const c = canvasRef.current
    c.getContext('2d').clearRect(0, 0, c.width, c.height)
    setEmpty(true); onChange?.(true)
  }

  useImperativeHandle(ref, () => ({
    isEmpty: () => empty,
    toDataURL: () => {
      // Flatten onto white at a fixed small size so the PNG stays well under the server's size limit.
      const src = canvasRef.current
      const out = document.createElement('canvas')
      out.width = 600; out.height = Math.round(600 * (src.height / src.width))
      const ctx = out.getContext('2d')
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(src, 0, 0, out.width, out.height)
      return out.toDataURL('image/png')
    },
  }), [empty])

  return (
    <div>
      <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-stone-400 bg-white">
        <canvas
          ref={canvasRef} className="block h-44 w-full touch-none" aria-label="Signature area. Sign with your finger."
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
        />
        {empty && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-base font-semibold text-ink-faint">Sign here / यहाँ हस्ताक्षर करें</p>}
      </div>
      <button type="button" onClick={clear} className="mt-2 flex min-h-[2.75rem] items-center gap-2 rounded-lg px-3 text-base font-bold text-ink-soft active:bg-stone-200">
        <Eraser className="h-5 w-5" aria-hidden /> Clear / मिटाएँ
      </button>
    </div>
  )
})
