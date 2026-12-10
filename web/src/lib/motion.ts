import type { Transition, Variants } from 'motion/react'

/* Un solo vocabulario de movimiento para toda la interfaz. */

/** Pestañas y selectores: rápido y sin rebote. */
export const snappy: Transition = { type: 'spring', stiffness: 420, damping: 34 }
/** Botones, íconos y etiquetas: con un rebote corto. */
export const bouncy: Transition = { type: 'spring', stiffness: 420, damping: 18 }
/** Tarjetas y bloques que entran. */
export const soft: Transition = { type: 'spring', stiffness: 170, damping: 22 }

/** Contenedor: sus hijos entran uno tras otro. */
export const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.04 } },
}
/** Hijo: sube y aparece. */
export const rise: Variants = {
  hidden: { opacity: 0, y: 28 },
  show: { opacity: 1, y: 0, transition: soft },
}
/** Hijo: entra desde la izquierda (listas y filas). */
export const slideIn: Variants = {
  hidden: { opacity: 0, x: -22 },
  show: { opacity: 1, x: 0, transition: soft },
}
