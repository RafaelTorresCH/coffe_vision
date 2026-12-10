import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { CameraOff, LoaderCircle, LockKeyhole, SwitchCamera } from 'lucide-react'
import { Corners } from '@/components/LiveView'

/** Lado máximo del recorte que se manda a la Pi: el modelo lo reduce a 640 de todas formas. */
const MAX_SIDE = 1280

export interface DeviceCameraHandle {
  /** Toma el cuadrado central del cuadro actual como JPEG. */
  capture: () => Promise<Blob | null>
}

interface Props {
  handle: Ref<DeviceCameraHandle>
  analyzing: boolean
  onReady: (ready: boolean) => void
  /** Puerto HTTPS de la Pi, para ofrecer el cambio cuando se entra por http://. */
  httpsPort: number | null
  expanded: boolean
  /** Botón de la esquina (pantalla completa). */
  action?: ReactNode
}

type CamState = 'starting' | 'live' | 'insecure' | 'denied' | 'nocam' | 'error'

/**
 * Video en vivo de la cámara del dispositivo que tiene la página abierta (webcam del PC,
 * cámara trasera del celular). El navegador solo la presta en un contexto seguro
 * (HTTPS o localhost): por http://IP:8000 se ofrece pasar a https://IP:8443.
 */
export function DeviceCamera({ handle, analyzing, onReady, httpsPort, expanded, action }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [state, setState] = useState<CamState>(() =>
    !window.isSecureContext || !navigator.mediaDevices?.getUserMedia ? 'insecure' : 'starting',
  )
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string | null>(() => localStorage.getItem('cv-device-cam'))
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  const [frozen, setFrozen] = useState<string | null>(null)

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  useEffect(() => {
    if (state === 'insecure') return
    let cancelled = false
    setState('starting')
    const video: MediaTrackConstraints = deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    navigator.mediaDevices
      .getUserMedia({ video, audio: false })
      .catch((e: DOMException) => {
        // La cámara guardada ya no existe (otro equipo, la desconectaron): se pide cualquiera.
        if (deviceId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
          localStorage.removeItem('cv-device-cam')
          return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        }
        throw e
      })
      .then(async (stream) => {
        if (cancelled) return stream.getTracks().forEach((t) => t.stop())
        stop()
        streamRef.current = stream
        const v = videoRef.current
        if (v) {
          v.srcObject = stream
          await v.play().catch(() => {})
        }
        // Los nombres de las cámaras solo se ven después de dar permiso.
        const all = await navigator.mediaDevices.enumerateDevices()
        if (!cancelled) setDevices(all.filter((d) => d.kind === 'videoinput'))
      })
      .catch((e: DOMException) => {
        if (cancelled) return
        setState(e.name === 'NotAllowedError' ? 'denied' : e.name === 'NotFoundError' ? 'nocam' : 'error')
      })
    return () => {
      cancelled = true
    }
  }, [deviceId, state === 'insecure', stop]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => stop, [stop])
  useEffect(() => onReady(state === 'live'), [state, onReady])

  useImperativeHandle(
    handle,
    () => ({
      capture: async () => {
        const v = videoRef.current
        if (!v || !v.videoWidth) return null
        const side = Math.min(v.videoWidth, v.videoHeight)
        const out = Math.min(side, MAX_SIDE)
        const canvas = document.createElement('canvas')
        canvas.width = out
        canvas.height = out
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, out, out)
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92))
        if (blob) setFrozen(URL.createObjectURL(blob))
        return blob
      },
    }),
    [],
  )

  // Al terminar el análisis el video vuelve a moverse.
  useEffect(() => {
    if (!analyzing && frozen) {
      URL.revokeObjectURL(frozen)
      setFrozen(null)
    }
  }, [analyzing, frozen])

  const switchCamera = () => {
    if (devices.length < 2) return
    const cur = streamRef.current?.getVideoTracks()[0]?.getSettings().deviceId
    const i = devices.findIndex((d) => d.deviceId === cur)
    const next = devices[(i + 1) % devices.length].deviceId
    localStorage.setItem('cv-device-cam', next)
    setDeviceId(next)
  }

  const portrait = dims ? dims.h > dims.w : false
  // Se fija el ancho según la proporción del video. Con un alto máximo la caja quedaba más
  // ancha que el video y el cuadro guía marcaba más de lo que se analiza.
  const ratio = dims ? dims.w / dims.h : 16 / 9
  const width = expanded
    ? `min(100vw, calc(100dvh * ${ratio}))`
    : `min(100%, calc(max(100dvh - 17rem, 15rem) * ${ratio}))`
  const httpsUrl = httpsPort ? `https://${location.hostname}:${httpsPort}${location.pathname}` : null

  return (
    <div
      className={`relative overflow-hidden bg-zinc-950 ${expanded ? '' : 'rounded-xl'}`}
      style={state === 'live' ? { aspectRatio: String(ratio), width } : { width: '100%', maxWidth: 'calc(max(100dvh - 17rem, 18rem) * 16 / 9)', minHeight: '18rem', aspectRatio: '16 / 9' }}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => {
          const v = e.currentTarget
          setDims({ w: v.videoWidth, h: v.videoHeight })
          setState('live')
        }}
        onResize={(e) => {
          const v = e.currentTarget
          if (v.videoWidth) setDims({ w: v.videoWidth, h: v.videoHeight })
        }}
        className={`absolute inset-0 size-full object-contain transition-opacity duration-300 ${state === 'live' ? 'opacity-100' : 'opacity-0'}`}
      />
      {frozen && <img src={frozen} alt="" aria-hidden className="absolute inset-0 m-auto aspect-square max-h-full max-w-full object-contain" />}

      {state === 'live' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className={`relative aspect-square ${portrait ? 'w-full' : 'h-full'}`}>
            <div className="absolute inset-0 shadow-[0_0_0_100vmax_rgb(9_9_11/0.6)]" />
            <Corners active={analyzing} />
            {analyzing && (
              <div className="absolute inset-0 overflow-hidden">
                <div className="scanline absolute inset-x-0 top-0 h-full bg-gradient-to-b from-transparent via-[#a9d3b3]/30 to-transparent" />
              </div>
            )}
          </div>
        </div>
      )}

      {state === 'live' && devices.length > 1 && !analyzing && (
        <button
          onClick={switchCamera}
          aria-label="Cambiar de cámara"
          title="Cambiar de cámara"
          className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm transition hover:bg-black/80"
        >
          <SwitchCamera className="size-5" aria-hidden />
        </button>
      )}

      {(state === 'live' || expanded) && action}

      {state === 'live' && !expanded && (
        <p className="pointer-events-none absolute bottom-[4%] left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3.5 py-1 text-[0.95rem] font-medium whitespace-nowrap text-white backdrop-blur-sm">
          {analyzing ? 'Analizando la hoja…' : 'Pon la hoja dentro del cuadro'}
        </p>
      )}

      {state === 'starting' && (
        <div className="absolute inset-0 flex items-center justify-center gap-3 text-[1.05rem] text-zinc-300">
          <LoaderCircle className="size-6 animate-spin" aria-hidden /> Abriendo la cámara…
        </div>
      )}

      {state !== 'live' && state !== 'starting' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center text-zinc-100">
          {state === 'insecure' ? (
            <LockKeyhole className="size-10 text-zinc-400" aria-hidden />
          ) : (
            <CameraOff className="size-10 text-zinc-400" aria-hidden />
          )}
          <p className="max-w-[28rem] text-[1.1rem] leading-snug">
            {state === 'insecure'
              ? 'El navegador solo presta la cámara en la versión segura (https) de la página.'
              : state === 'denied'
                ? 'No se dio permiso para usar la cámara. Actívalo en el candado de la barra de direcciones y recarga.'
                : state === 'nocam'
                  ? 'Este dispositivo no tiene cámara. Usa la webcam de la Pi o sube una foto.'
                  : 'No se pudo abrir la cámara. Puede que otra app la esté usando.'}
          </p>
          {state === 'insecure' && httpsUrl && (
            <>
              <a
                href={httpsUrl}
                className="mt-1 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-5 text-[1rem] font-semibold text-zinc-950 transition hover:bg-zinc-200"
              >
                <LockKeyhole className="size-4" aria-hidden /> Abrir versión segura
              </a>
              <p className="max-w-[28rem] text-[0.85rem] leading-snug text-zinc-400">
                La primera vez el navegador avisa que el certificado no es de confianza: toca «Avanzado» y «Continuar». Es el
                certificado propio de la Pi.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
