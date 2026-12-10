import { useEffect, useRef, useState } from 'react'
import { CameraOff, LoaderCircle } from 'lucide-react'
import { HintPill, MediaFrame } from '@/components/MediaFrame'

// Identifica esta pestaña: la Pi le mantiene un solo video aunque tenga que reconectar.
const TAB = Math.random().toString(36).slice(2)

const STALL_MS = 6000
const PROBE_W = 64
const PROBE_H = 36

interface Props {
  src: string | null
  online: boolean
  analyzing: boolean
  /** Hay fila: todavía no es el turno de esta foto. */
  waiting: boolean
}

/**
 * Video en vivo de la webcam de la Pi (MJPEG por /api/stream). El cuadro marca exactamente
 * lo que se analiza: el recorte cuadrado central de la foto (alto × alto, centrado).
 * Al analizar se congela y pasa un barrido. Llena a su contenedor.
 */
export function LiveView({ src, online, analyzing, waiting }: Props) {
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [dims, setDims] = useState({ w: 1920, h: 1080 })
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
    const t = setInterval(() => {
      const { naturalWidth: w = 0, naturalHeight: h = 0 } = imgRef.current ?? {}
      setLoaded(w > 0)
      if (w > 0) setDims((d) => (d.w === w && d.h === h ? d : { w, h }))
    }, 400)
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

  return (
    <div className="absolute inset-0">
      <MediaFrame
        w={dims.w}
        h={dims.h}
        analyzing={analyzing}
        guide={showVideo}
        media={
          <>
            {streaming && (
              <img
                ref={imgRef}
                alt="Video en vivo de la cámara"
                className={`absolute inset-0 size-full transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
                onError={() => setLoaded(false)}
              />
            )}
            <canvas
              ref={canvasRef}
              aria-hidden
              className={`absolute inset-0 size-full transition-opacity duration-150 ${frozen ? 'opacity-100' : 'opacity-0'}`}
            />
          </>
        }
      />

      {!showVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-10 text-center text-zinc-100">
          <CameraOff className="size-10 text-zinc-400" aria-hidden />
          <p className="max-w-[26rem] text-[1.15rem] leading-snug">
            La webcam no responde. Revisa el cable USB, o cambia a la cámara del celular.
          </p>
        </div>
      )}
      {showVideo && !loaded && !frozen && (
        <div className="absolute inset-0 flex items-center justify-center gap-3 text-[1.05rem] text-zinc-300">
          <LoaderCircle className="size-6 animate-spin" aria-hidden /> Conectando con la cámara…
        </div>
      )}
      {showVideo && loaded && <HintPill analyzing={analyzing} waiting={waiting} />}
    </div>
  )
}
