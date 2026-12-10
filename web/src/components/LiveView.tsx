import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CameraOff, LoaderCircle } from 'lucide-react'

// Identifica esta pestaña: la Pi le mantiene un solo video aunque tenga que reconectar.
const TAB = Math.random().toString(36).slice(2)

const STALL_MS = 6000
const PROBE_W = 64
const PROBE_H = 36

interface Props {
  src: string | null
  online: boolean
  analyzing: boolean
  expanded: boolean
  /** Botón de la esquina (pantalla completa). */
  action?: ReactNode
}

/**
 * Video en vivo de la webcam de la Pi (MJPEG por /api/stream). El cuadro marca exactamente
 * lo que se analiza: el recorte cuadrado central de la foto (alto × alto, centrado). En
 * celular vertical se ve solo ese cuadrado. Al analizar se congela y pasa un barrido.
 */
export function LiveView({ src, online, analyzing, expanded, action }: Props) {
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [frozen, setFrozen] = useState(false)
  const [retry, setRetry] = useState(0)
  const [visible, setVisible] = useState(!document.hidden)
  const showVideo = Boolean(src) && online
  const streaming = showVideo && visible

  // Un MJPEG no avisa bien cuándo llega el primer cuadro: se mira naturalWidth.
  useEffect(() => {
    if (!streaming) {
      setLoaded(false)
      return
    }
    const t = setInterval(() => setLoaded((imgRef.current?.naturalWidth ?? 0) > 0), 400)
    return () => clearInterval(t)
  }, [streaming, retry])

  // Vigilante: con la cámara viva cada cuadro trae algo de ruido del sensor, así que la imagen
  // nunca queda idéntica. Si deja de cambiar 6 s, el stream se trabó (pasa tras
  // reiniciar la Pi o la cámara: queda un cuadro a medias) y se reconecta sin recargar la página.
  useEffect(() => {
    if (!streaming || !loaded || analyzing) return
    const probe = document.createElement('canvas')
    probe.width = PROBE_W
    probe.height = PROBE_H
    const ctx = probe.getContext('2d', { willReadFrequently: true })
    let last = 0
    let since = performance.now()
    const t = setInterval(() => {
      const img = imgRef.current
      const now = performance.now()
      if (!img || !ctx || document.hidden || !img.naturalWidth) {
        since = now
        return
      }
      let sig = 0
      try {
        // Un trozo del centro a resolución real: reducir la foto entera promediaría el ruido.
        const sx = Math.max(0, (img.naturalWidth - PROBE_W) / 2)
        const sy = Math.max(0, (img.naturalHeight - PROBE_H) / 2)
        ctx.drawImage(img, sx, sy, PROBE_W, PROBE_H, 0, 0, PROBE_W, PROBE_H)
        const d = ctx.getImageData(0, 0, PROBE_W, PROBE_H).data
        for (let i = 0; i < d.length; i += 4) sig = (Math.imul(sig, 31) + d[i] + (d[i + 1] << 8) + (d[i + 2] << 16)) | 0
      } catch {
        clearInterval(t) // video de otro origen: no se puede leer, queda solo el reintento por error
        return
      }
      if (sig !== last) {
        last = sig
        since = now
      } else if (now - since > STALL_MS) {
        since = now
        setRetry((n) => n + 1)
      }
    }, 1000)
    return () => clearInterval(t)
  }, [streaming, loaded, analyzing, retry])

  // Pestaña oculta o celular bloqueado: se corta el video para no gastar el Wi-Fi de la Pi.
  // Al volver, reconecta.
  useEffect(() => {
    const onVis = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // El navegador no cierra un MJPEG al quitar el <img>: hay que quitarle el src.
  useEffect(() => {
    const img = imgRef.current
    if (!img || !streaming) return
    img.src = `${src}?c=${TAB}&r=${retry}`
    return () => img.removeAttribute('src')
  }, [src, streaming, retry])

  // Si el video no arranca o se cae, reintenta a los 5, 10, 20 y 30 s.
  useEffect(() => {
    if (streaming && !loaded) {
      const t = setTimeout(() => setRetry((n) => n + 1), Math.min(5000 * 2 ** Math.min(retry, 3), 30000))
      return () => clearTimeout(t)
    }
  }, [streaming, loaded, retry])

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

  // En celular vertical object-cover deja ver justo el cuadrado central, que es lo analizado.
  const fit = 'absolute inset-0 size-full object-cover sm:object-contain'

  return (
    <div
      className={`relative aspect-square overflow-hidden bg-zinc-950 sm:aspect-video ${
        expanded
          ? 'w-[min(100vw,100dvh)] sm:w-[min(100vw,calc(100dvh*16/9))]'
          : 'w-full rounded-xl lg:max-w-[calc((100dvh-17rem)*16/9)]'
      }`}
    >
      {streaming && (
        <img
          ref={imgRef}
          alt="Video en vivo de la cámara"
          className={`${fit} transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
          onError={() => setLoaded(false)}
        />
      )}
      <canvas
        ref={canvasRef}
        aria-hidden
        className={`${fit} transition-opacity duration-150 ${frozen ? 'opacity-100' : 'opacity-0'}`}
      />

      {/* Fuera del cuadro: atenuado. Dentro: exactamente lo que verá el modelo. */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative size-full sm:aspect-square sm:h-full sm:w-auto">
          <div className="absolute inset-0 shadow-[0_0_0_100vmax_rgb(9_9_11/0.6)]" />
          <Corners active={analyzing} />
          {analyzing && (
            <div className="absolute inset-0 overflow-hidden">
              <div className="scanline absolute inset-x-0 top-0 h-full bg-gradient-to-b from-transparent via-[#a9d3b3]/30 to-transparent" />
            </div>
          )}
        </div>
      </div>

      {!showVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-10 text-center text-zinc-100">
          <CameraOff className="size-10 text-zinc-400" aria-hidden />
          <p className="max-w-[26rem] text-[1.15rem] leading-snug">
            La webcam no responde. Revisa el cable USB, o cambia a la cámara del celular.
          </p>
        </div>
      )}
      {showVideo && !loaded && (
        <div className="absolute inset-0 flex items-center justify-center gap-3 text-[1.05rem] text-zinc-300">
          <LoaderCircle className="size-6 animate-spin" aria-hidden /> Conectando con la cámara…
        </div>
      )}

      {!expanded && (
        <p className="pointer-events-none absolute bottom-[4%] left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3.5 py-1 text-[0.95rem] font-medium whitespace-nowrap text-white backdrop-blur-sm">
          {analyzing ? 'Analizando la hoja…' : 'Pon la hoja dentro del cuadro'}
        </p>
      )}
      {(showVideo || expanded) && action}
    </div>
  )
}

export function Corners({ active }: { active: boolean }) {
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
