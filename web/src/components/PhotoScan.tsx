import { motion } from 'motion/react'
import { HintPill } from '@/components/MediaFrame'

/** La foto que se está analizando, sobre el escenario, mientras la Pi responde. */
export function PhotoScan({ src, waiting }: { src: string; waiting: boolean }) {
  return (
    <motion.div
      className="absolute inset-0 overflow-hidden bg-zinc-950"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <img src={src} alt="" className="absolute inset-0 size-full object-contain" />
      <div className="scanline absolute inset-x-0 top-0 h-full bg-gradient-to-b from-transparent via-[#a9d3b3]/35 to-transparent" />
      <HintPill analyzing waiting={waiting} />
    </motion.div>
  )
}
