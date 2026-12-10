import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Swap } from '@/components/Motion'
import { bouncy } from '@/lib/motion'

interface Props {
  /** Tamaño real del video. */
  w: number
  h: number
  analyzing: boolean
  /** false mientras no hay video: no se dibuja el cuadro guía. */
  guide: boolean
  /** El video (o lo que lo reemplace): llena su caja. */
  media: ReactNode
  /** Lo que va dentro del cuadro guía, p. ej. la foto congelada. */
  inGuide?: ReactNode
}

/**
 * Encaja el video en el espacio que haya, sin importar su forma, con una sola regla: el
 * cuadrado central (lo único que analiza el modelo) siempre se ve completo. Si alcanza,
 * además el video llena todo el espacio. El cuadro guía sale de la misma cuenta, así que
 * marca exactamente lo que se analiza.
 */
export function MediaFrame({ w, h, analyzing, guide, media, inGuide }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const short = Math.min(w, h)
  const scale = Math.min(Math.max(box.w / w, box.h / h), Math.min(box.w, box.h) / short)
  const side = short * scale

  return (
    <div ref={ref} className="absolute inset-0 overflow-hidden">
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        style={{ width: w * scale, height: h * scale }}
      >
        {media}
      </div>
      {guide && side > 0 && (
        <div
          data-guide
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{ width: side, height: side }}
        >
          {inGuide}
          {/* Fuera del cuadro: atenuado. Dentro: exactamente lo que verá el modelo. */}
          <div className="absolute inset-0 shadow-[0_0_0_100vmax_rgb(9_9_11/0.6)]" />
          {/* Al analizar las esquinas laten hacia adentro, como una cámara enfocando. */}
          <motion.div
            className="absolute inset-0"
            initial={{ opacity: 0, scale: 1.12 }}
            animate={{ opacity: 1, scale: analyzing ? [1, 0.92, 1] : 1 }}
            transition={analyzing ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' } : bouncy}
          >
            <Corners active={analyzing} />
          </motion.div>
          {analyzing && (
            <div className="absolute inset-0 overflow-hidden">
              <div className="scanline absolute inset-x-0 top-0 h-full bg-gradient-to-b from-transparent via-[#a9d3b3]/30 to-transparent" />
            </div>
          )}
        </div>
      )}
      {/* Destello de obturador al tomar la foto */}
      <AnimatePresence>
        {analyzing && (
          <motion.div
            key="flash"
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-white"
            initial={{ opacity: 0.75 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

function Corners({ active }: { active: boolean }) {
  const arm = `absolute size-[11%] border-[0.25rem] drop-shadow-[0_0_2px_rgb(0_0_0/0.9)] transition-colors duration-200 ${active ? 'border-[#a9d3b3]' : 'border-white'}`
  return (
    <>
      <span className={`${arm} top-[3%] left-[3%] rounded-tl-lg border-r-0 border-b-0`} />
      <span className={`${arm} top-[3%] right-[3%] rounded-tr-lg border-b-0 border-l-0`} />
      <span className={`${arm} bottom-[3%] left-[3%] rounded-bl-lg border-t-0 border-r-0`} />
      <span className={`${arm} right-[3%] bottom-[3%] rounded-br-lg border-t-0 border-l-0`} />
    </>
  )
}

/** Texto sobre el video. */
export function HintPill({ analyzing, waiting = false }: { analyzing: boolean; waiting?: boolean }) {
  const text = waiting ? 'Esperando turno…' : analyzing ? 'Analizando la hoja…' : 'Pon la hoja dentro del cuadro'
  return (
    <p className="pointer-events-none absolute bottom-[4%] left-1/2 -translate-x-1/2 overflow-hidden rounded-full bg-black/70 px-3.5 py-1 text-[0.95rem] font-medium whitespace-nowrap text-white">
      <Swap id={text} className="block">
        {text}
      </Swap>
    </p>
  )
}
