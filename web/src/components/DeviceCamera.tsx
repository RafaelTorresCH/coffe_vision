import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Ref, SyntheticEvent } from 'react'
import { Camera, CameraOff, LoaderCircle, LockKeyhole, RotateCw, SwitchCamera } from 'lucide-react'
import { HintPill, MediaFrame } from '@/components/MediaFrame'
import { CAMERA_HASH, canStreamCamera } from '@/lib/demo'
import { isTouchDevice } from '@/lib/photo'

/** Lado máximo del recorte que se manda a la Pi: el modelo lo reduce a 640 de todas formas. */
const MAX_SIDE = 1280

export interface DeviceCameraHandle {
  /** Toma el cuadrado central del cuadro actual como JPEG. */
  capture: () => Promise<Blob | null>
}

interface Props {
  handle: Ref<DeviceCameraHandle>
  analyzing: boolean
  /** Hay fila: todavía no es el turno de esta foto. */
  waiting: boolean
  onReady: (ready: boolean) => void
  /** Puerto HTTPS de la Pi, para ofrecer el cambio cuando se entra por http://. */
  httpsPort: number | null
}

/** blocked: el navegador tiene permiso, pero el sistema operativo le niega la cámara. */
type CamState = 'starting' | 'live' | 'insecure' | 'denied' | 'blocked' | 'nocam' | 'error'

/** En el celular, sin https, el botón «Tomar foto» abre la cámara del teléfono: se puede seguir sin certificado. */
const TOUCH = isTouchDevice()
/** Cómo se acepta el certificado propio de la Pi: cada navegador lo dice distinto. */
const CERT_STEPS = /iphone|ipad/i.test(navigator.userAgent)
  ? 'toca «Mostrar detalles» y luego «visitar este sitio web»'
  : 'toca «Avanzado» y «Continuar»'

const MESSAGES: Record<Exclude<CamState, 'starting' | 'live'>, string> = {
  insecure: TOUCH
    ? 'Toca «Tomar foto» para abrir la cámara del celular.'
    : 'El navegador solo presta la cámara en la versión segura (https) de la página.',
  denied: 'Falta el permiso de cámara. Tócalo en el ícono junto a la dirección de la página, dale «Permitir» y reintenta.',
  blocked: /windows/i.test(navigator.userAgent)
    ? 'Windows tiene bloqueada la cámara para este navegador. Actívala en Configuración, Privacidad y seguridad, Cámara; y reintenta.'
    : 'El equipo tiene bloqueada la cámara para este navegador. Dale permiso en los ajustes y reintenta.',
  nocam: 'Este dispositivo no tiene cámara. Usa la webcam de la Pi o sube una foto.',
  error: 'No se pudo abrir la cámara. Puede que otra app la esté usando: ciérrala y reintenta.',
}

async function reasonOf(e: DOMException): Promise<CamState> {
  if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'nocam'
  if (e.name !== 'NotAllowedError') return 'error'
  if (/system/i.test(e.message)) return 'blocked'
  // Si la página sí tiene permiso y aun así falla, el que bloquea es el sistema.
  const p = await navigator.permissions?.query({ name: 'camera' as PermissionName }).catch(() => null)
  return p?.state === 'granted' ? 'blocked' : 'denied'
}

/**
 * Video en vivo de la cámara del dispositivo que tiene la página abierta (webcam del PC,
 * cámara trasera del celular). El navegador solo la presta en un contexto seguro
 * (HTTPS o localhost): por http://IP:8000 se ofrece pasar a https://IP:8443.
 */
export function DeviceCamera({ handle, analyzing, waiting, onReady, httpsPort }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [state, setState] = useState<CamState>(() => (canStreamCamera() ? 'starting' : 'insecure'))
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string | null>(() => localStorage.getItem('cv-device-cam'))
  const [attempt, setAttempt] = useState(0)
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  const [frozen, setFrozen] = useState<string | null>(null)
  const secure = state !== 'insecure'

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  useEffect(() => {
    if (!secure) return
    let cancelled = false
    setState('starting')
    stop() // muchos Android no abren la segunda cámara si la primera sigue encendida
    const size = { width: { ideal: 1920 }, height: { ideal: 1080 } }
    const anyCamera = () => navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, ...size }, audio: false })
    const first = deviceId
      ? navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId }, ...size }, audio: false })
      : anyCamera()
    first
      .catch((e: DOMException) => {
        // La cámara guardada ya no sirve (otro equipo, desconectada, ocupada): se pide cualquiera.
        if (deviceId && !cancelled && e.name !== 'NotAllowedError') {
          localStorage.removeItem('cv-device-cam')
          return anyCamera()
        }
        throw e
      })
      .then(async (stream) => {
        if (cancelled) return stream.getTracks().forEach((t) => t.stop())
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
      .catch(async (e: DOMException) => {
        const why = await reasonOf(e)
        if (!cancelled) setState(why)
      })
    return () => {
      cancelled = true
    }
  }, [deviceId, attempt, secure, stop])

  useEffect(() => stop, [stop])
  useEffect(() => onReady(state === 'live'), [state, onReady])
  useEffect(() => () => onReady(false), [onReady])

  // Si dan el permiso después, o vuelven a la página con la cámara apagada, se reabre sola.
  useEffect(() => {
    if (!secure) return
    let status: PermissionStatus | null = null
    let alive = true
    const onPermission = () => status?.state === 'granted' && retry()
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((s) => {
        if (!alive) return
        status = s
        s.addEventListener('change', onPermission)
      })
      .catch(() => {})
    const onVisible = () => {
      if (!document.hidden && streamRef.current?.getVideoTracks()[0]?.readyState === 'ended') retry()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      status?.removeEventListener('change', onPermission)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [secure, retry])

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

  const readDims = (e: SyntheticEvent<HTMLVideoElement>) => {
    const { videoWidth: w, videoHeight: h } = e.currentTarget
    if (w) setDims({ w, h })
  }
  const httpsUrl = httpsPort ? `https://${location.hostname}:${httpsPort}${location.pathname}${location.search}${CAMERA_HASH}` : null

  return (
    <div className="absolute inset-0">
      <MediaFrame
        w={dims?.w ?? 1920}
        h={dims?.h ?? 1080}
        analyzing={analyzing}
        guide={state === 'live'}
        inGuide={frozen && <img src={frozen} alt="" aria-hidden className="absolute inset-0 size-full" />}
        media={
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => {
              readDims(e)
              setState('live')
            }}
            onResize={readDims} // al girar el celular cambian las medidas del video
            className={`absolute inset-0 size-full transition-opacity duration-300 ${state === 'live' ? 'opacity-100' : 'opacity-0'}`}
          />
        }
      />

      {state === 'live' && devices.length > 1 && !analyzing && (
        <button
          type="button"
          onClick={switchCamera}
          aria-label="Cambiar de cámara"
          title="Cambiar de cámara"
          className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
        >
          <SwitchCamera className="size-5" aria-hidden />
        </button>
      )}

      {state === 'live' && <HintPill analyzing={analyzing} waiting={waiting} />}

      {state === 'starting' && (
        <div className="absolute inset-0 flex items-center justify-center gap-3 text-[1.05rem] text-zinc-300">
          <LoaderCircle className="size-6 animate-spin" aria-hidden /> Abriendo la cámara…
        </div>
      )}

      {state !== 'live' && state !== 'starting' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center-safe gap-3 overflow-y-auto px-8 py-4 text-center text-zinc-100" role="alert">
          {state === 'insecure' && TOUCH ? (
            <Camera className="size-10 shrink-0 text-zinc-400" aria-hidden />
          ) : state === 'insecure' ? (
            <LockKeyhole className="size-10 shrink-0 text-zinc-400" aria-hidden />
          ) : (
            <CameraOff className="size-10 shrink-0 text-zinc-400" aria-hidden />
          )}
          <p className="max-w-[30rem] text-[1.1rem] leading-snug">{MESSAGES[state]}</p>
          {state === 'insecure'
            ? httpsUrl && (
                <>
                  <a
                    href={httpsUrl}
                    className={`mt-1 inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-5 text-[1rem] font-semibold transition ${
                      TOUCH ? 'border border-white/40 text-white' : 'bg-white text-zinc-950 hover:bg-zinc-200'
                    }`}
                  >
                    <LockKeyhole className="size-4" aria-hidden /> {TOUCH ? 'Ver video en vivo' : 'Abrir versión segura'}
                  </a>
                  <p className="max-w-[28rem] text-[0.85rem] leading-snug text-zinc-400">
                    La primera vez el navegador avisa que el certificado no es de confianza: {CERT_STEPS}. Es el certificado propio de
                    la Pi.
                  </p>
                </>
              )
            : state !== 'nocam' && (
                <button
                  type="button"
                  onClick={retry}
                  className="mt-1 inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-white px-5 text-[1rem] font-semibold text-zinc-950 transition hover:bg-zinc-200"
                >
                  <RotateCw className="size-4" aria-hidden /> Reintentar
                </button>
              )}
        </div>
      )}
    </div>
  )
}
