import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { animate, AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Card } from '@/components/ui/card'
import { soft } from '@/lib/motion'

export const MotionCard = motion.create(Card)

/** Número que cuenta hasta su valor, y que al cambiar sigue desde donde iba. */
export function AnimatedNumber({ value, format }: { value: number; format: (v: number) => string }) {
  const reduce = useReducedMotion()
  const ref = useRef<HTMLSpanElement>(null)
  const fmt = useRef(format)
  const from = useRef(0)
  // React pinta este texto una sola vez; de ahí en adelante lo escribe la animación.
  const [first] = useState(() => format(value))
  useLayoutEffect(() => {
    fmt.current = format
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const paint = (v: number) => {
      from.current = v
      el.textContent = fmt.current(v)
    }
    if (reduce || document.hidden || from.current === value) return paint(value)
    paint(from.current)
    const run = animate(from.current, value, { duration: 0.9, ease: [0.16, 1, 0.3, 1], onUpdate: paint })
    return () => run.stop()
  }, [value, reduce])
  return (
    <>
      <span ref={ref} aria-hidden>
        {first}
      </span>
      {/* El lector de pantalla oye solo el valor final, no la cuenta. */}
      <span className="sr-only">{format(value)}</span>
    </>
  )
}

/** Cambia un contenido por otro: el viejo sale por arriba y el nuevo entra por abajo. */
export function Swap({ id, className, children }: { id: string | number; className?: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={id}
        className={className}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.14 }}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  )
}

/** Contenido de una pestaña: entra desde el lado hacia el que se navegó. */
export function Panel({ dir, children }: { dir: number; children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, x: dir * 70 }} animate={{ opacity: 1, x: 0 }} transition={soft}>
      {children}
    </motion.div>
  )
}
