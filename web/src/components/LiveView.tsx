import { useEffect, useRef, useState } from 'react'
import { CameraOff, LoaderCircle, Maximize2, Minimize2, ScanLine } from 'lucide-react'

// Identifica esta pestaña: la Pi le mantiene un solo video aunque tenga que reconectar.
const TAB = Math.random().toString(36).slice(2)

interface Props {
  src: string | null
  online: boolean
  analyzing: boolean
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  onAnalyze: () => void
  canAnalyze: boolean
  /** Resumen del último análisis, para la barra de la pantalla completa. */
  verdict: string | null
}

/**
 * Video en vivo (MJPEG que la app reenvía en /api/stream, mismo origen).
 * El cuadro marca exactamente lo que se analiza: el recorte cuadrado central.
 * En pantallas angostas (celular vertical) se muestra solo ese cuadrado.
 * Pantalla completa: API Fullscreen donde existe; en iPhone, cubre la ventana.
 */
export function LiveView({ src, online, analyzing, expanded, onExpandedChange, onAnalyze, canAnalyze, verdict }: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [frozen, setFrozen] = useState(false)
  const [retry, setRetry] = useState(0)
  const [visible, setVisible] = useState(!document.hidden)
  const showVideo = Boolean(src) && online
  const streaming = showVideo && visible

  // Congela el último cuadro visible mientras la Pi analiza (solo se dibuja, no se lee).
  useEffect(() => {
    const img = imgRef.current
    const canvas = canvasRef.current
    if (analyzing && img && canvas && loaded) {
      canvas.width = img.naturalWidth || 1920
      canvas.height = img.naturalHeight || 1080
      try {
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
        setFrozen(true)
      } catch {
        setFrozen(false)
      }
    } else {
      setFrozen(false)
    }
  }, [analyzing, loaded])

  // Pestaña oculta: se corta el video para no gastar el Wi-Fi de la Pi.
  useEffect(() => {
    const onVisibility = () => {
      setVisible(!document.hidden)
      if (document.hidden) setLoaded(false)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // El navegador no cierra un MJPEG al quitar el <img>: hay que quitarle el src.
  useEffect(() => {
    const img = imgRef.current
    if (!img || !streaming) return
    img.src = `${src}?c=${TAB}&r=${retry}`
    return () => img.removeAttribute('src')
  }, [src, streaming, retry])

  // onLoad no es confiable con MJPEG en todos los navegadores: se confirma el primer
  // cuadro mirando naturalWidth.
  useEffect(() => {
    if (loaded || !streaming) return
    const t = setInterval(() => {
      if ((imgRef.current?.naturalWidth ?? 0) > 0) setLoaded(true)
    }, 250)
    return () => clearInterval(t)
  }, [loaded, streaming, retry])

  // Si el video no arranca o se cae, reintenta a los 4, 8, 16 y 30 s.
  useEffect(() => {
    if (streaming && !loaded) {
      const t = setTimeout(() => setRetry((n) => n + 1), Math.min(4000 * 2 ** Math.min(retry, 3), 30000))
      return () => clearTimeout(t)
    }
  }, [streaming, loaded, retry])

  // Pantalla completa: Esc o el botón la cierran; se bloquea el scroll de la página.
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

  const fit = 'absolute inset-0 size-full object-cover sm:object-contain'

  return (
    <div
      ref={rootRef}
      className={expanded ? 'fixed inset-0 z-50 flex items-center justify-center bg-black' : 'relative'}
    >
      <div
        className={`relative aspect-square overflow-hidden bg-well sm:aspect-video ${
          expanded ? 'w-[min(100vw,100dvh)] sm:w-[min(100vw,calc(100dvh*16/9))]' : 'w-full rounded-md'
        }`}
      >
        {streaming && (
          <img
            ref={imgRef}
            alt=""
            aria-label="Video en vivo de la cámara"
            className={`${fit} ${loaded ? 'opacity-100' : 'opacity-0'}`}
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(false)}
          />
        )}
        <canvas
          ref={canvasRef}
          aria-hidden
          className={`${fit} transition-opacity duration-150 ${frozen ? 'opacity-100' : 'opacity-0'}`}
        />

        {/* Fuera del cuadro: atenuado. Dentro: lo que verá el modelo. En celular vertical
            el visor ya es ese cuadrado. */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative size-full sm:aspect-square sm:h-full sm:w-auto">
            <div className="absolute inset-0 shadow-[0_0_0_100vmax_rgb(14_26_19/0.55)]" />
            <Corners active={analyzing} />
            {analyzing && (
              <div className="absolute inset-0 overflow-hidden">
                <div className="scanline absolute inset-x-0 top-0 h-full bg-gradient-to-b from-transparent via-[rgb(196_232_160/0.28)] to-transparent" />
              </div>
            )}
          </div>
        </div>

        {!showVideo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center text-[#cfe0c9]">
            <CameraOff className="size-9 opacity-80" aria-hidden />
            <p className="max-w-sm text-[15px] leading-relaxed">
              La cámara no responde. Revisa el cable USB de la webcam. Mientras tanto puedes subir una foto.
            </p>
          </div>
        )}
        {showVideo && !loaded && (
          <div className="absolute inset-0 flex items-center justify-center text-[#cfe0c9]">
            <LoaderCircle className="size-8 animate-spin" aria-label="Conectando con la cámara" />
          </div>
        )}

        {!expanded && (
          <p className="pointer-events-none absolute bottom-3 left-3 rounded-sm bg-[rgb(14_26_19/0.78)] px-2.5 py-1 text-[13px] text-[#dfeadb]">
            {analyzing ? 'Analizando la hoja…' : 'Pon la hoja dentro del cuadro'}
          </p>
        )}
      </div>

      {showVideo && (
        <button
          type="button"
          onClick={() => onExpandedChange(!expanded)}
          aria-label={expanded ? 'Salir de pantalla completa' : 'Ver la cámara a pantalla completa'}
          title={expanded ? 'Salir (Esc)' : 'Pantalla completa'}
          className={`absolute grid size-11 place-items-center rounded-md bg-[rgb(14_26_19/0.72)] text-[#eef1ea] hover:bg-[rgb(14_26_19/0.95)] ${
            expanded ? 'top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))]' : 'top-3 right-3'
          }`}
        >
          {expanded ? <Minimize2 className="size-5" /> : <Maximize2 className="size-5" />}
        </button>
      )}

      {expanded && (
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-4 bg-[rgb(14_26_19/0.88)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[#eef1ea] sm:px-6">
          <p className="min-w-0 flex-1 truncate text-[17px] font-medium" aria-live="polite">
            {analyzing ? 'Analizando la hoja…' : (verdict ?? 'Pon la hoja dentro del cuadro')}
          </p>
          <button
            type="button"
            onClick={onAnalyze}
            disabled={!canAnalyze || analyzing}
            className="inline-flex h-12 shrink-0 items-center gap-2 rounded-md bg-[#eef1ea] px-5 text-[16px] font-semibold text-[#15261c] disabled:opacity-50"
          >
            {analyzing ? <LoaderCircle className="size-5 animate-spin" /> : <ScanLine className="size-5" />}
            Analizar hoja
          </button>
        </div>
      )}
    </div>
  )
}

function Corners({ active }: { active: boolean }) {
  const c = active ? '#c4e8a0' : '#f4f8f1'
  const arm = 'absolute size-9 border-[3px] transition-colors duration-200'
  return (
    <>
      <span className={`${arm} top-3 left-3 border-r-0 border-b-0`} style={{ borderColor: c }} />
      <span className={`${arm} top-3 right-3 border-b-0 border-l-0`} style={{ borderColor: c }} />
      <span className={`${arm} bottom-3 left-3 border-t-0 border-r-0`} style={{ borderColor: c }} />
      <span className={`${arm} right-3 bottom-3 border-t-0 border-l-0`} style={{ borderColor: c }} />
    </>
  )
}
