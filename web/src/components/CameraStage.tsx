import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { LoaderCircle, Maximize2, Minimize2, ScanLine } from 'lucide-react'

interface StageProps {
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  analyzing: boolean
  canAnalyze: boolean
  onAnalyze: () => void
  /** Último veredicto, para leerlo sin salir de la pantalla completa. */
  verdict: string | null
  children: ReactNode
}

/**
 * Marco de la cámara. A pantalla completa usa la del navegador donde existe; en iPhone,
 * que no la permite para un video en página, cubre la ventana.
 */
export function CameraStage({ expanded, onExpandedChange, analyzing, canAnalyze, onAnalyze, verdict, children }: StageProps) {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!expanded) return
    const root = rootRef.current
    if (root?.requestFullscreen && !document.fullscreenElement) root.requestFullscreen().catch(() => {})
    const onChange = () => {
      if (!document.fullscreenElement) onExpandedChange(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExpandedChange(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [expanded, onExpandedChange])

  return (
    <div
      ref={rootRef}
      className={`flex items-center justify-center ${expanded ? 'fixed inset-0 z-50 bg-black' : 'w-full'}`}
    >
      {children}
      {expanded && (
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-4 bg-black/75 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white sm:px-6">
          <p className="min-w-0 flex-1 truncate text-[1.1rem] font-medium" aria-live="polite">
            {analyzing ? 'Analizando la hoja…' : (verdict ?? 'Pon la hoja dentro del cuadro')}
          </p>
          <button
            type="button"
            onClick={onAnalyze}
            disabled={!canAnalyze || analyzing}
            className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-white px-5 text-[1.05rem] font-semibold text-zinc-950 disabled:opacity-50"
          >
            {analyzing ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <ScanLine className="size-5" aria-hidden />}
            Analizar hoja
          </button>
        </div>
      )}
    </div>
  )
}

/** Botón para entrar y salir de la pantalla completa; va en la esquina del video. */
export function ExpandButton({ expanded, onClick }: { expanded: boolean; onClick: () => void }) {
  const Icon = expanded ? Minimize2 : Maximize2
  const label = expanded ? 'Salir de pantalla completa' : 'Ver la cámara a pantalla completa'
  return (
    <button
      type="button"
      onClick={(e) => {
        // Con el mouse se suelta el foco: si no, la barra espaciadora volvería a pulsar este
        // botón en vez de analizar la hoja.
        if (e.detail > 0) e.currentTarget.blur()
        onClick()
      }}
      aria-label={label}
      title={label}
      className="absolute top-3 left-3 flex size-11 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
    >
      <Icon className="size-5" aria-hidden />
    </button>
  )
}
