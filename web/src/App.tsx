import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ReactNode } from 'react'
import { BrainCircuit, Camera, Cpu, ImageUp, LoaderCircle, ScanLine, Smartphone, Webcam } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Slider } from '@/components/ui/slider'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CameraStage } from '@/components/CameraStage'
import { LiveView } from '@/components/LiveView'
import { DeviceCamera, type DeviceCameraHandle } from '@/components/DeviceCamera'
import { LogoMark, LogoWord } from '@/components/Logo'
import { Panel, Swap } from '@/components/Motion'
import { ResultBody } from '@/components/ResultBody'
import { AnnotatedImage, EmptyResult, verdictOf } from '@/components/ResultView'
import { PhotoScan } from '@/components/PhotoScan'
import { PiPanel } from '@/components/PiPanel'
import { Welcome } from '@/components/Welcome'
import {
  analyzeCamera,
  analyzeUpload,
  ApiError,
  getStatus,
  pct,
  streamUrl,
  type Analysis,
  type AnalysisResult,
  type Status,
} from '@/lib/api'
import { canStreamCamera, hasAccepted, isGuest, rememberAccepted } from '@/lib/demo'
import { isTouchDevice, preparePhoto } from '@/lib/photo'
import { bouncy, snappy, soft } from '@/lib/motion'
import { useMedia } from '@/lib/useMedia'

// El carrusel de gráficas pesa: se descarga solo si alguien abre la pestaña.
const ModelPanel = lazy(() => import('@/components/ModelPanel').then((m) => ({ default: m.ModelPanel })))

const HISTORY = 8
/** Reintentos cuando la fila de la Pi está llena. */
const RETRIES = 6
const TABS = ['analizar', 'modelo', 'pi']

/** De dónde sale la foto: la webcam USB conectada a la Pi, o la cámara del dispositivo que abrió la página. */
type Source = 'usb' | 'device'

/** Si la fila está llena (409) vuelve a intentar unas veces, a destiempo de los demás, antes de rendirse. */
async function inTurn<T>(run: () => Promise<T>, onWait: () => void): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run()
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409 || i >= RETRIES) throw e
      onWait()
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2000))
    }
  }
}

function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = reject
    img.src = url
  })
}

export default function App() {
  const touch = isTouchDevice()
  // Invitado de la demo: solo la cámara de su celular, sin la webcam de la Pi.
  const guest = touch && isGuest()
  const [welcome, setWelcome] = useState(() => touch && !hasAccepted())
  // Celular y tableta: la cámara ocupa toda la pantalla y el resultado sube encima.
  const compact = !useMedia('(min-width: 1024px)')
  const [status, setStatus] = useState<Status | null>(null)
  const [offline, setOffline] = useState(false)
  // dir: hacia qué lado se navegó, para que el contenido entre desde ahí.
  const [{ tab, dir }, setNav] = useState({ tab: 'analizar', dir: 0 })
  const setTab = (next: string) =>
    setNav((n) => (n.tab === next ? n : { tab: next, dir: Math.sign(TABS.indexOf(next) - TABS.indexOf(n.tab)) }))
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<Analysis[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [conf, setConf] = useState(() => Number(localStorage.getItem('cv-conf') ?? 0.25))
  // El celular siempre arranca con su propia cámara (y no gasta Wi-Fi en el video de la webcam);
  // el PC, con la última que se usó.
  const [source, setSource] = useState<Source>(() =>
    touch ? 'device' : ((localStorage.getItem('cv-source') as Source | null) ?? 'usb'),
  )
  /** Cuántas fotos hay en la fila mientras se espera la respuesta. */
  const [queue, setQueue] = useState(0)
  /** Foto subida que se está analizando, para mostrarla mientras tanto. */
  const [pending, setPending] = useState<string | null>(null)
  const [deviceLive, setDeviceLive] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [resultOpen, setResultOpen] = useState(false)
  const deviceCam = useRef<DeviceCameraHandle>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const idRef = useRef(0)

  useEffect(() => {
    let alive = true
    const tick = () => {
      if (document.hidden) return
      getStatus()
        .then((s) => alive && (setStatus(s), setOffline(false)))
        .catch(() => alive && setOffline(true))
    }
    tick()
    // Con muchos celulares en la demo, cada consulta le pesa a la Pi: ellos preguntan menos.
    const t = setInterval(tick, touch ? 8000 : 3000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      alive = false
      clearInterval(t)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [touch])

  // Un análisis normal toma 1 a 2 s. Si va para largo, se pregunta si hay fila.
  useEffect(() => {
    if (!busy) return
    let alive = true
    const check = () =>
      getStatus()
        .then((s) => alive && setQueue(s.waiting ?? 0))
        .catch(() => {})
    const first = setTimeout(check, 2500)
    const t = setInterval(check, 4000)
    return () => {
      alive = false
      clearTimeout(first)
      clearInterval(t)
      setQueue(0)
    }
  }, [busy])

  useEffect(() => localStorage.setItem('cv-conf', String(conf)), [conf])
  useEffect(() => localStorage.setItem('cv-source', source), [source])

  const finish = useCallback(
    async (r: AnalysisResult, imageUrl: string, fileName?: string) => {
      const { w, h } = await imageSize(imageUrl)
      const a: Analysis = { ...r, id: ++idRef.current, at: new Date(), imageUrl, imageWidth: w, imageHeight: h, fileName }
      setHistory((hs) => {
        for (const old of hs.slice(HISTORY - 1)) if (old.imageUrl.startsWith('blob:')) URL.revokeObjectURL(old.imageUrl)
        return [a, ...hs].slice(0, HISTORY)
      })
      setSelected(a.id)
      setResultOpen(true)
    },
    [],
  )

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) toast.warning('Hay mucha gente analizando. Intenta otra vez en un momento.')
    else if (e instanceof ApiError && e.status === 503) toast.error('La webcam no responde. Revisa el cable USB o usa la cámara del celular.')
    else if (e instanceof ApiError && e.status === 413) toast.error('La foto es demasiado grande (máx. 15 MB).')
    else if (e instanceof TypeError) toast.error('No hay conexión con la Raspberry Pi. ¿Estás en la misma red Wi‑Fi?')
    else toast.error(e instanceof Error ? e.message : 'No se pudo analizar la foto.')
  }

  const runCamera = useCallback(async () => {
    if (busy) return
    setResultOpen(false)
    setBusy(true)
    try {
      const r = await inTurn(() => analyzeCamera(conf), () => setQueue(1))
      await finish(r, r.image!)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }, [busy, conf, finish])

  /** Manda una foto (ya preparada en este dispositivo) a la Pi. */
  const upload = useCallback(
    async (photo: Blob, label?: string) => {
      const url = URL.createObjectURL(photo)
      try {
        const r = await inTurn(() => analyzeUpload(photo, conf), () => setQueue(1))
        await finish(r, url, label)
      } catch (e) {
        URL.revokeObjectURL(url)
        fail(e)
      }
    },
    [conf, finish],
  )

  // Cámara en vivo de este dispositivo: se toma el cuadrado central del cuadro actual.
  const runDevice = useCallback(async () => {
    if (busy || !deviceLive) return
    setResultOpen(false)
    setBusy(true)
    try {
      const shot = await deviceCam.current?.capture()
      if (shot) await upload(shot, touch ? 'Cámara del celular' : 'Cámara de este equipo')
      else toast.error('La cámara todavía no entrega imagen.')
    } finally {
      setBusy(false)
    }
  }, [busy, deviceLive, upload, touch])

  const runPhoto = async (file: File) => {
    if (busy) return
    setResultOpen(false)
    setBusy(true)
    const url = URL.createObjectURL(file)
    setPending(url) // se ve de una, mientras el celular la reduce
    try {
      const photo = await preparePhoto(file)
      await upload(photo, file.name && !/^image\.\w+$/i.test(file.name) ? file.name : 'Foto del celular')
    } finally {
      setPending(null)
      setBusy(false)
      URL.revokeObjectURL(url)
    }
  }

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) runPhoto(f)
    e.target.value = ''
  }

  // Barra espaciadora = Analizar hoja (cómodo para presentar).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.code !== 'Space' || tab !== 'analizar') return
      if (el.closest('button, input, a, [role="slider"], [role="tab"], [role="radio"]')) return
      e.preventDefault()
      if (source === 'usb') runCamera()
      else runDevice()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [runCamera, runDevice, tab, source])

  const current = history.find((h) => h.id === selected) ?? null
  const cameraOnline = Boolean(status?.camera.online) && !offline
  const ready = Boolean(status?.model_ready)
  const canPick = !busy && ready && !offline
  // Celular sin video en vivo (p. ej. entró por http://): la cámara nativa sí funciona.
  const shootMode = source === 'device' && !deviceLive && touch ? 'photo' : 'live'
  const canShoot = ready && (source === 'usb' ? cameraOnline : shootMode === 'photo' ? canPick : deviceLive)
  const shoot = () => {
    if (source === 'usb') runCamera()
    else if (shootMode === 'photo') cameraInput.current?.click()
    else runDevice()
  }
  // El mismo toque que acepta abre la cámara: en vivo con https, o la del celular con http.
  const accept = () => {
    rememberAccepted()
    flushSync(() => setWelcome(false)) // quita el inert antes de tocar el selector de foto
    if (!canStreamCamera()) cameraInput.current?.click()
  }
  const waiting = busy && queue > 0
  const dark = compact || expanded
  const switcher = guest ? null : <SourceSwitch value={source} onChange={setSource} disabled={busy} dark={dark} touch={touch} />
  const slider = <ConfSlider conf={conf} setConf={setConf} />
  const toaster = <Toaster theme="light" position="top-center" richColors />
  // La foto toma el alto que sobra, para que el resultado quepa sin scroll (lo demás, en rem).
  const rows = new Set(current?.detections.map((d) => d.class_id)).size || 1
  const restRem = 22.5 + 3.3 * rows + (history.length > 1 ? 5.5 : 0)
  const body = (photoHeight: string) =>
    current && <ResultBody a={current} busy={busy} history={history} onSelect={setSelected} photoHeight={photoHeight} />

  return (
    <>
    <AnimatePresence>{welcome && <Welcome key="bienvenida" onAccept={accept} />}</AnimatePresence>
    <Tabs value={tab} onValueChange={(v) => setTab(String(v))} inert={welcome} className="h-dvh gap-0 overflow-hidden bg-background">
      {!expanded && toaster}

      <header className="z-30 shrink-0 border-b bg-card">
        <div className="mx-auto flex max-w-[110rem] items-center gap-6 px-4 py-2 md:px-6">
          <h1 className="flex min-w-0 items-center gap-2.5">
            <LogoMark className="size-10 shrink-0 max-md:size-9" />
            <span className="sr-only">CoffeeVision</span>
            <LogoWord aria-hidden className="h-[1.35rem] w-auto text-primary md:h-[1.5rem]" />
          </h1>

          {/* Escritorio: pestañas arriba. Celular: barra fija abajo, como una app. */}
          <TabsList
            className="h-11 gap-1 rounded-xl bg-muted p-1 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:h-(--nav) max-md:w-full max-md:justify-around max-md:rounded-none max-md:border-t max-md:bg-card max-md:px-2 max-md:pt-1.5 max-md:pb-[max(0.375rem,env(safe-area-inset-bottom))]"
          >
            <NavTab value="analizar" icon={ScanLine} active={tab === 'analizar'}>
              Analizar
            </NavTab>
            <NavTab value="modelo" icon={BrainCircuit} active={tab === 'modelo'}>
              Modelo
            </NavTab>
            <NavTab value="pi" icon={Cpu} active={tab === 'pi'}>
              Raspberry Pi
            </NavTab>
          </TabsList>

          <StatusBadges status={status} offline={offline} onOpenPi={() => setTab('pi')} />
        </div>
      </header>

      {/* Una sola pantalla, sin scroll: la cámara toma el alto que sobre. */}
      <TabsContent value="analizar" className="min-h-0 text-base max-md:pb-(--nav)">
        <main className="mx-auto flex h-full max-w-[110rem] flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(24rem,34%)] lg:gap-5 lg:overflow-y-auto lg:p-4">
          {/* ---------- Captura ---------- */}
          {/* Solo opacidad: un transform aquí rompería el position:fixed de la pantalla completa. */}
          <motion.section
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.35 }}
            aria-label="Cámara"
            className="flex min-h-0 flex-1 flex-col lg:min-h-[24rem] lg:gap-3.5 lg:rounded-2xl lg:border lg:bg-card lg:p-4 lg:shadow-sm"
          >
            {!compact && (
              <div className="flex shrink-0 items-center justify-between gap-5">
                {switcher}
                {slider}
              </div>
            )}

            <CameraStage
              expanded={expanded}
              onExpandedChange={setExpanded}
              compact={compact}
              analyzing={busy}
              waiting={waiting}
              canShoot={canShoot}
              onShoot={shoot}
              shootMode={shootMode}
              canPick={canPick}
              onPick={() => galleryInput.current?.click()}
              sourceSwitch={switcher}
              settings={slider}
              lastThumb={current && <LastThumb a={current} onClick={() => setResultOpen(true)} />}
              result={body('max(11rem, min(46dvh, 100dvh - 28rem))')}
              resultOpen={resultOpen}
              onResultOpenChange={setResultOpen}
              toaster={expanded && toaster}
            >
              {source === 'usb' ? (
                <LiveView src={status ? streamUrl(status) : null} online={cameraOnline} analyzing={busy} waiting={waiting} />
              ) : (
                // La cámara no se pide hasta que acepten la bienvenida.
                !welcome && (
                  <DeviceCamera
                    handle={deviceCam}
                    analyzing={busy}
                    waiting={waiting}
                    onReady={setDeviceLive}
                    // Al invitado no se le complica con el certificado: toma la foto con su cámara.
                    httpsPort={guest ? null : (status?.https_port ?? null)}
                  />
                )
              )}
              <AnimatePresence>{pending && <PhotoScan key="foto" src={pending} waiting={waiting} />}</AnimatePresence>
            </CameraStage>

            {!compact && (
              <div className="flex shrink-0 items-center gap-3">
                <Button
                  size="lg"
                  onClick={shoot}
                  disabled={busy || !canShoot}
                  className="h-13 flex-1 overflow-hidden rounded-xl px-6 text-[1.15rem] font-semibold transition-colors"
                  render={<motion.button whileHover={{ scale: 1.012 }} whileTap={{ scale: 0.97 }} transition={bouncy} />}
                >
                  <Swap id={waiting ? 'waiting' : busy ? 'busy' : shootMode} className="flex items-center gap-2.5">
                    {busy ? (
                      <LoaderCircle className="size-5 animate-spin" aria-hidden />
                    ) : shootMode === 'photo' ? (
                      <Camera className="size-5" aria-hidden />
                    ) : (
                      <ScanLine className="size-5" aria-hidden />
                    )}
                    {waiting ? 'Esperando turno…' : busy ? 'Analizando…' : shootMode === 'photo' ? 'Tomar foto' : 'Analizar hoja'}
                    {!busy && !touch && (
                      <Kbd className="ml-1 h-6 bg-primary-foreground/20 px-1.5 text-[0.8rem] text-primary-foreground">Espacio</Kbd>
                    )}
                  </Swap>
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => galleryInput.current?.click()}
                  disabled={!canPick}
                  className="h-13 gap-2 rounded-xl px-5 text-[1.05rem] transition-colors"
                  render={<motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.95 }} transition={bouncy} />}
                >
                  <ImageUp className="size-5" aria-hidden /> Subir foto
                </Button>
              </div>
            )}
            {/* capture="environment": abre la cámara trasera del celular. Funciona por http://. */}
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} />
            <input ref={galleryInput} type="file" accept="image/*" className="hidden" onChange={onPick} />
          </motion.section>

          {/* ---------- Resultado (en celular sube sobre la cámara) ---------- */}
          {!compact && (
            <motion.section
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ ...soft, delay: 0.08 }}
              className="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto rounded-2xl border bg-card p-5 shadow-sm"
              aria-label="Resultado"
              aria-live="polite"
              aria-busy={busy}
            >
              {body(`max(11rem, 100dvh - ${restRem}rem)`) ?? (
                <EmptyResult ready={ready || !status} source={source} touch={touch} />
              )}
            </motion.section>
          )}
        </main>
      </TabsContent>

      <TabsContent value="modelo" className="min-h-0 overflow-x-hidden overflow-y-auto text-base max-md:pb-(--nav)">
        <Panel dir={dir}>
          <Suspense fallback={<p className="p-5 text-[1.05rem] text-muted-foreground">Cargando…</p>}>
            <ModelPanel />
          </Suspense>
        </Panel>
      </TabsContent>
      <TabsContent value="pi" className="min-h-0 overflow-x-hidden overflow-y-auto text-base max-md:pb-(--nav)">
        <Panel dir={dir}>
          <PiPanel status={status} />
        </Panel>
      </TabsContent>
    </Tabs>
    </>
  )
}

/** Último resultado, junto al botón de disparo: lo vuelve a abrir. */
function LastThumb({ a, onClick }: { a: Analysis; onClick: () => void }) {
  const v = verdictOf(a)
  return (
    <motion.button
      key={a.id}
      type="button"
      onClick={onClick}
      initial={{ opacity: 0, scale: 0.3 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={{ scale: 0.88 }}
      transition={bouncy}
      aria-label={`Ver el último resultado: ${v.text}`}
      className="flex flex-col items-center gap-1 text-[0.8rem] font-medium text-white/80 outline-none focus-visible:[&>span]:ring-3"
    >
      <span className="block size-11 overflow-hidden rounded-xl border-2 ring-[#a9d3b3]" style={{ borderColor: v.color }}>
        <AnnotatedImage a={a} compact className="size-full rounded-none" />
      </span>
      Resultado
    </motion.button>
  )
}

function NavTab({ value, icon: Icon, active, children }: { value: string; icon: LucideIcon; active: boolean; children: ReactNode }) {
  return (
    <TabsTrigger
      value={value}
      className="h-full gap-2 rounded-lg px-4 text-[0.95rem] max-md:flex-col max-md:gap-0.5 max-md:px-2 max-md:py-1.5 max-md:text-[0.75rem] group-data-[variant=default]/tabs-list:data-active:bg-transparent group-data-[variant=default]/tabs-list:data-active:shadow-none"
    >
      {active && (
        <motion.span
          layoutId="pestana"
          transition={snappy}
          className="absolute inset-0 rounded-lg bg-background shadow-sm max-md:bg-accent max-md:shadow-none"
          aria-hidden
        />
      )}
      <motion.span
        className="relative"
        initial={false}
        animate={active ? { scale: [1, 1.25, 1], rotate: [0, -8, 0] } : { scale: 1, rotate: 0 }}
        transition={{ duration: 0.4 }}
      >
        <Icon className="size-[1.1rem] max-md:size-5" aria-hidden />
      </motion.span>
      <span className="relative">{children}</span>
    </TabsTrigger>
  )
}

interface SwitchProps {
  value: Source
  onChange: (s: Source) => void
  disabled: boolean
  dark: boolean
  /** Celular: su cámara va de primera. */
  touch: boolean
}

function SourceSwitch({ value, onChange, disabled, dark, touch }: SwitchProps) {
  const pill = useId()
  const opts: { id: Source; label: ReactNode; icon: LucideIcon }[] = [
    {
      id: 'usb',
      label: (
        <span>
          Webcam <span className="max-sm:sr-only">de la</span> Pi
        </span>
      ),
      icon: Webcam,
    },
    { id: 'device', label: 'Mi cámara', icon: Smartphone },
  ]
  if (touch) opts.reverse()
  return (
    <div role="radiogroup" aria-label="Fuente de la foto" className={`flex shrink-0 rounded-xl p-1 max-sm:w-full ${dark ? 'bg-white/12' : 'bg-muted'}`}>
      {opts.map(({ id, label, icon: Icon }) => {
        const on = value === id
        return (
          <button
            key={id}
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(id)}
            className={`relative flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-[0.92rem] font-medium whitespace-nowrap transition-all disabled:opacity-50 max-sm:flex-1 max-sm:gap-1.5 max-sm:px-1.5 ${
              on
                ? 'text-foreground'
                : dark
                  ? 'text-white/75 hover:text-white'
                  : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {on && <motion.span layoutId={pill} transition={snappy} className="absolute inset-0 rounded-lg bg-card shadow-sm" aria-hidden />}
            <Icon className="relative size-4 shrink-0" aria-hidden />
            <span className="relative">{label}</span>
          </button>
        )
      })}
    </div>
  )
}

function ConfSlider({ conf, setConf }: { conf: number; setConf: (v: number) => void }) {
  return (
    <div className="mx-auto flex w-full max-w-[24rem] min-w-0 items-center gap-3 lg:mr-0">
      <span id="conf-label" className="text-[0.92rem] whitespace-nowrap opacity-75">
        Confianza mínima
      </span>
      <Slider
        aria-labelledby="conf-label"
        min={5}
        max={90}
        step={5}
        value={[Math.round(conf * 100)]}
        onValueChange={(v) => setConf((Array.isArray(v) ? v[0] : v) / 100)}
        className="slider-lg"
      />
      <Badge variant="secondary" className="h-7 min-w-[3.6rem] px-2 text-[0.92rem] tabular-nums">
        {pct(conf)}
      </Badge>
    </div>
  )
}

function StatusBadges({ status, offline, onOpenPi }: { status: Status | null; offline: boolean; onOpenPi: () => void }) {
  if (offline)
    return (
      <Badge variant="destructive" className="ml-auto h-8 shrink-0 px-3 text-[0.85rem]">
        <span className="max-sm:hidden">Sin conexión con la Raspberry Pi</span>
        <span className="sm:hidden">Sin conexión</span>
      </Badge>
    )
  const s = status?.system
  const power = !s ? 'idle' : s.undervoltage_now ? 'bad' : s.undervoltage_seen ? 'warn' : 'ok'
  const cam = !status ? 'idle' : status.camera.online ? 'ok' : 'bad'
  const model = !status ? 'idle' : status.model_ready ? 'ok' : 'warn'
  const temp = s?.temp_c ?? null
  const tempTone = temp === null ? 'idle' : temp >= 80 ? 'bad' : temp >= 70 ? 'warn' : 'ok'
  const rank = { idle: 0, ok: 1, warn: 2, bad: 3 } as const
  const worst = [cam, model, power, tempTone].reduce((a, b) => (rank[b as keyof typeof rank] > rank[a as keyof typeof rank] ? b : a), 'idle')
  const dot = (tone: string) => (
    <span className="relative size-2" aria-hidden>
      {(tone === 'bad' || tone === 'warn') && (
        <span className={`absolute inset-0 rounded-full motion-safe:animate-ping ${tone === 'bad' ? 'bg-red-500' : 'bg-amber-500'}`} />
      )}
      <span
        className={`absolute inset-0 rounded-full transition-colors duration-500 ${{ ok: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', idle: 'bg-zinc-300' }[tone]}`}
      />
    </span>
  )
  const chip = 'h-8 gap-2 rounded-lg px-3 text-[0.85rem] font-medium'
  const toneCls = (t: string) =>
    t === 'warn' ? 'border-amber-300 bg-amber-50 text-amber-800' : t === 'bad' ? 'border-red-300 bg-red-50 text-red-700' : ''
  return (
    <button onClick={onOpenPi} title="Ver el estado de la Raspberry Pi" className="ml-auto flex shrink-0 items-center gap-2 rounded-lg">
      {/* Celular: un solo indicador con el peor estado. */}
      <Badge variant="outline" className={`${chip} lg:hidden ${toneCls(worst)}`}>
        {dot(worst)} {temp !== null ? `${temp.toFixed(0)} °C` : 'Pi'}
      </Badge>
      <span className="flex items-center gap-2 max-lg:hidden">
        <Badge variant="outline" className={chip}>
          {dot(cam)} Webcam
        </Badge>
        <Badge variant="outline" className={chip}>
          {dot(model)} Modelo
        </Badge>
        <Badge variant="outline" className={`${chip} ${toneCls(power)}`}>
          {dot(power)} {power === 'bad' ? 'Subvoltaje ahora' : power === 'warn' ? 'Fuente débil' : 'Energía'}
        </Badge>
        {temp !== null && (
          <Badge variant="outline" className={`${chip} tabular-nums ${toneCls(tempTone === 'ok' ? '' : tempTone)}`}>
            {temp.toFixed(0)}&nbsp;°C
          </Badge>
        )}
      </span>
    </button>
  )
}
