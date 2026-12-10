import { useEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { Camera } from 'lucide-react'
import { LogoMark, LogoWord } from '@/components/Logo'
import { bouncy, rise, stagger } from '@/lib/motion'

/**
 * Bienvenida del celular. El mismo toque que acepta abre la cámara; al irse, la pantalla se
 * cierra como un ojo sobre el logo.
 */
export function Welcome({ onAccept }: { onAccept: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus({ preventScroll: true }), [])
  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bienvenida"
      initial={{ clipPath: 'circle(150% at 22% 18%)' }}
      animate={{ clipPath: 'circle(150% at 22% 18%)' }}
      exit={{ clipPath: 'circle(0% at 22% 18%)' }}
      transition={{ duration: 0.55, ease: [0.7, 0, 0.2, 1] }}
      className="fixed inset-0 z-[60] overflow-y-auto bg-primary text-primary-foreground"
    >
      <motion.div
        variants={stagger}
        initial="hidden"
        animate="show"
        className="mx-auto flex min-h-full max-w-[28rem] flex-col px-7 short:max-w-[50rem] short:flex-row short:items-center short:gap-10 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex flex-1 flex-col">
          <LogoMark className="-ml-3 size-[min(9rem,21dvh)]" />
          <LogoWord className="h-6 w-auto self-start text-[#dcebc9]" />

          <div className="my-auto space-y-3 py-6 short:pb-0">
            <motion.h2 id="bienvenida" variants={rise} className="text-[2.1rem] leading-[1.08] font-bold tracking-tight text-balance">
              ¿Esta hoja de café está enferma?
            </motion.h2>
            <motion.p variants={rise} className="text-[1.15rem] leading-snug text-[#e6f0dc]">
              Tómale una foto y en segundos sabes si tiene roya, coco o minador.
            </motion.p>
          </div>
        </div>

        <motion.div variants={rise} className="space-y-4 short:flex-1">
          <p className="text-[0.95rem] leading-snug text-[#dcebc9]">
            Tu foto se analiza en la Raspberry Pi de esta demo. No sale a internet ni se guarda.
          </p>
          <motion.button
            ref={button}
            type="button"
            onClick={onAccept}
            whileTap={{ scale: 0.95 }}
            transition={bouncy}
            className="flex h-15 w-full items-center justify-center gap-3 rounded-2xl bg-[#f2b84b] px-5 text-[1.15rem] font-bold text-[#1d3a24] outline-none focus-visible:ring-4 focus-visible:ring-white"
          >
            <Camera className="size-6 shrink-0" strokeWidth={2.4} aria-hidden /> Acepto y abrir la cámara
          </motion.button>
        </motion.div>
      </motion.div>
    </motion.div>
  )
}
