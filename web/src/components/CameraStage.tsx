import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Camera, ImageUp, Maximize2, Minimize2, ScanLine, SlidersHorizontal, X } from 'lucide-react'
import { AnimatePresence, motion, useDragControls } from 'motion/react'
import { Swap } from '@/components/Motion'
import { bouncy, snappy } from '@/lib/motion'
import { useMedia } from '@/lib/useMedia'

interface StageProps {
  /** Pantalla completa. */
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  /**
   * Celular y tableta: el escenario es la cámara entera, con su botón de disparo y el
   * resultado encima, como la app de cámara. En computador, los controles van por fuera.
   */
  compact: boolean
  analyzing: boolean
  /** Hay fila: todavía no es el turno de esta foto. */
  waiting: boolean
  canShoot: boolean
  onShoot: () => void
  /** 'photo': el botón abre la cámara nativa del celular (no hay video en vivo). */
  shootMode: 'live' | 'photo'
  canPick: boolean
  onPick: () => void
  /** Selector webcam de la Pi / mi cámara. */
  sourceSwitch: ReactNode
  /** Ajuste de confianza, para el panel de ajustes. */
  settings: ReactNode
  /** Miniatura del último resultado. */
  lastThumb: ReactNode
  /** Resultado completo; se muestra encima de la cámara. */
  result: ReactNode
  resultOpen: boolean
  onResultOpenChange: (open: boolean) => void
  /** Avisos: a pantalla completa solo se ve lo que está dentro del escenario. */
  toaster: ReactNode
  /** El video. */
  children: ReactNode
}

/**
 * Escenario de la cámara. A pantalla completa usa la del navegador donde existe; en iPhone,
 * que no la permite para un video en página, cubre la ventana. Todo lo que debe verse a
 * pantalla completa (botones, resultado, avisos) vive aquí dentro.
 */
export function CameraStage(p: StageProps) {
  const { expanded, onExpandedChange, compact, resultOpen, onResultOpenChange } = p
  const rootRef = useRef<HTMLDivElement>(null)
  const [tuning, setTuning] = useState(false)
  const dark = compact || expanded

  useEffect(() => {
    if (!expanded) return
    const root = rootRef.current
    if (root?.requestFullscreen && !document.fullscreenElement) root.requestFullscreen().catch(() => {})
    const onChange = () => {
      if (!document.fullscreenElement) onExpandedChange(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.body.style.overflow = overflow
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [expanded, onExpandedChange])

  // Escape cierra primero el resultado y después la pantalla completa.
  useEffect(() => {
    if (!dark) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (resultOpen) onResultOpenChange(false)
      else if (expanded) onExpandedChange(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dark, resultOpen, expanded, onResultOpenChange, onExpandedChange])

  return (
    <div
      ref={rootRef}
      className={`stage flex min-h-0 bg-zinc-950 text-white ${
        expanded ? 'fixed inset-0 z-50' : compact ? 'relative flex-1 overflow-hidden' : 'relative flex-1 overflow-hidden rounded-xl'
      } ${dark ? 'stage-dark' : ''}`}
    >
      {p.toaster}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {dark && (
          <div className="flex shrink-0 items-center gap-2 px-3 py-2">
            <ExpandButton expanded={expanded} onClick={() => onExpandedChange(!expanded)} />
            <div className="flex min-w-0 flex-1 justify-center">{p.sourceSwitch}</div>
            <RoundButton label="Ajustes del análisis" pressed={tuning} onClick={() => setTuning((t) => !t)}>
              <SlidersHorizontal className="size-5" aria-hidden />
            </RoundButton>
          </div>
        )}
        <AnimatePresence initial={false}>
          {dark && tuning && (
            <motion.div
              key="ajustes"
              className="shrink-0 overflow-hidden"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={snappy}
            >
              <div className="px-5 pt-1 pb-3">{p.settings}</div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="relative min-h-0 flex-1">
          {p.children}
          {!dark && (
            <div className="absolute top-3 left-3">
              <ExpandButton expanded={expanded} onClick={() => onExpandedChange(true)} />
            </div>
          )}
        </div>
      </div>

      {dark && (
        <div className="stage-controls flex shrink-0 items-center justify-around">
          <div className="flex w-20 justify-center">
            <RoundButton label="Subir una foto" onClick={p.onPick} disabled={!p.canPick} caption="Galería">
              <ImageUp className="size-5" aria-hidden />
            </RoundButton>
          </div>
          <Shutter analyzing={p.analyzing} waiting={p.waiting} disabled={!p.canShoot} mode={p.shootMode} onClick={p.onShoot} />
          <div className="flex w-20 justify-center">{p.lastThumb}</div>
        </div>
      )}

      <AnimatePresence>
        {dark && resultOpen && p.result && (
          <ResultSheet key="resultado" onClose={() => onResultOpenChange(false)}>
            {p.result}
          </ResultSheet>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Botón de disparo, grande y siempre a la vista. */
function Shutter({ analyzing, waiting, disabled, mode, onClick }: { analyzing: boolean; waiting: boolean; disabled: boolean; mode: 'live' | 'photo'; onClick: () => void }) {
  const Icon = mode === 'photo' ? Camera : ScanLine
  const text = waiting ? 'En la fila…' : analyzing ? 'Analizando…' : mode === 'photo' ? 'Tomar foto' : 'Analizar'
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={disabled || analyzing}
      whileTap={{ scale: 0.88 }}
      transition={bouncy}
      className="group flex flex-col items-center gap-1.5 rounded-2xl px-2 text-[0.95rem] font-semibold outline-none disabled:text-white/60"
    >
      <span className="relative flex size-[4.5rem] items-center justify-center rounded-full group-focus-visible:ring-4 group-focus-visible:ring-[#a9d3b3]">
        {/* Aro: gira como indicador de progreso mientras la Pi analiza. */}
        <motion.svg
          viewBox="0 0 72 72"
          aria-hidden
          className="absolute inset-0 size-full"
          animate={analyzing ? { rotate: 360 } : { rotate: 0 }}
          transition={analyzing ? { duration: 1, repeat: Infinity, ease: 'linear' } : { duration: 0 }}
        >
          <motion.circle
            cx="36"
            cy="36"
            r="34"
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            initial={false}
            animate={{ pathLength: analyzing ? 0.28 : 1, stroke: analyzing ? '#a9d3b3' : disabled ? '#71717a' : '#ffffff' }}
            transition={{ duration: 0.35 }}
          />
        </motion.svg>
        <motion.span
          className="flex size-[3.4rem] items-center justify-center rounded-full bg-white text-[#2f5d3a] group-disabled:bg-white/50"
          animate={{ scale: analyzing ? 0.72 : 1 }}
          transition={bouncy}
        >
          <Icon className="size-7" strokeWidth={2.4} aria-hidden />
        </motion.span>
      </span>
      <span aria-live="polite">
        <Swap id={text} className="block">
          {text}
        </Swap>
      </span>
    </motion.button>
  )
}

/** El resultado sube sobre la cámara: en vertical desde abajo, en horizontal desde la derecha. */
function ResultSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const drag = useDragControls()
  // Igual que .stage-sheet en index.css: de lado en pantalla ancha o celular acostado.
  const side = useMedia('(min-width: 1024px), (max-height: 520px) and (orientation: landscape)')
  const away = side ? { x: '100%', y: 0 } : { x: 0, y: '100%' }
  useEffect(() => sheetRef.current?.focus({ preventScroll: true }), [])
  return (
    <div className="absolute inset-0 z-20">
      <motion.button
        type="button"
        tabIndex={-1}
        aria-label="Cerrar el resultado"
        onClick={onClose}
        className="absolute inset-0 bg-black/50"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      />
      {/* Se cierra arrastrando la cabecera hacia afuera, como en el celular. */}
      <motion.div
        ref={sheetRef}
        initial={away}
        animate={{ x: 0, y: 0 }}
        exit={away}
        transition={{ type: 'spring', stiffness: 320, damping: 34 }}
        drag={side ? 'x' : 'y'}
        dragListener={false}
        dragControls={drag}
        dragConstraints={{ top: 0, left: 0, right: 0, bottom: 0 }}
        dragElastic={{ top: 0, left: 0, right: 0.8, bottom: 0.8 }}
        onDragEnd={(_, i) => {
          const far = side ? i.offset.x : i.offset.y
          const fast = side ? i.velocity.x : i.velocity.y
          if (far > 110 || fast > 600) onClose()
        }}
        role="dialog"
        aria-label="Resultado del análisis"
        tabIndex={-1}
        className="stage-sheet absolute flex flex-col bg-card text-foreground shadow-2xl outline-none"
      >
        <div
          className="relative flex shrink-0 cursor-grab touch-none items-center justify-between gap-3 pt-2 pr-2 pl-5 active:cursor-grabbing"
          onPointerDown={(e) => drag.start(e)}
        >
          {!side && <span aria-hidden className="absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border" />}
          <p className="text-[1.05rem] font-semibold">Resultado</p>
          <button
            type="button"
            onClick={onClose}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="Cerrar el resultado"
            className="flex size-11 items-center justify-center rounded-full text-muted-foreground outline-none transition hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
        <div className="shrink-0 border-t bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[1.05rem] font-semibold text-primary-foreground outline-none transition hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Camera className="size-5" aria-hidden /> Analizar otra hoja
          </button>
        </div>
      </motion.div>
    </div>
  )
}

const tap = { whileHover: { scale: 1.08 }, whileTap: { scale: 0.88 }, transition: bouncy }

function RoundButton({
  label,
  caption,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string
  caption?: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <motion.button
      {...tap}
      type="button"
      onClick={(e) => {
        // Con el mouse se suelta el foco: si no, la barra espaciadora volvería a pulsar este
        // botón en vez de analizar la hoja.
        if (e.detail > 0) e.currentTarget.blur()
        onClick()
      }}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className="group flex flex-col items-center gap-1 text-[0.8rem] font-medium text-white/80 outline-none disabled:opacity-40"
    >
      <span
        className={`flex size-11 items-center justify-center rounded-full transition group-hover:bg-white/25 group-focus-visible:ring-3 group-focus-visible:ring-[#a9d3b3] ${
          pressed ? 'bg-white text-zinc-950' : 'bg-white/12 text-white'
        }`}
      >
        {children}
      </span>
      {caption}
    </motion.button>
  )
}

/** Botón para entrar y salir de la pantalla completa. */
function ExpandButton({ expanded, onClick }: { expanded: boolean; onClick: () => void }) {
  const Icon = expanded ? Minimize2 : Maximize2
  const label = expanded ? 'Salir de pantalla completa' : 'Ver la cámara a pantalla completa'
  return (
    <motion.button
      {...tap}
      type="button"
      onClick={(e) => {
        // Con el mouse se suelta el foco: si no, la barra espaciadora volvería a pulsar este
        // botón en vez de analizar la hoja.
        if (e.detail > 0) e.currentTarget.blur()
        onClick()
      }}
      aria-label={label}
      title={label}
      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-black/60 text-white outline-none transition-colors hover:bg-black/80 focus-visible:ring-3 focus-visible:ring-[#a9d3b3] in-[.stage-dark]:bg-white/12 in-[.stage-dark]:hover:bg-white/25"
    >
      <Icon className="size-5" aria-hidden />
    </motion.button>
  )
}
