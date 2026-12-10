import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BrainCircuit, Camera, Cpu, Eye, EyeOff, ImageUp, Leaf, LoaderCircle, ScanLine, Smartphone, Webcam } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Slider } from '@/components/ui/slider'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CameraStage, ExpandButton } from '@/components/CameraStage'
import { LiveView } from '@/components/LiveView'
import { DeviceCamera, type DeviceCameraHandle } from '@/components/DeviceCamera'
import { AnnotatedImage, aspectOf, EmptyResult, Findings, MarksNote, originOf, TimingLine, verdictOf, VerdictTitle } from '@/components/ResultView'
import { ModelPanel } from '@/components/ModelPanel'
import { PiPanel } from '@/components/PiPanel'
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
import { isTouchDevice, preparePhoto } from '@/lib/photo'

const HISTORY = 8

/** De dónde sale la foto: la webcam USB conectada a la Pi, o la cámara del dispositivo que abrió la página. */
type Source = 'usb' | 'device'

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
  const [status, setStatus] = useState<Status | null>(null)
  const [offline, setOffline] = useState(false)
  const [tab, setTab] = useState('analizar')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<Analysis[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [conf, setConf] = useState(() => Number(localStorage.getItem('cv-conf') ?? 0.25))
  // En el celular arranca con su propia cámara; en el PC, con la webcam de la Pi.
  const [source, setSource] = useState<Source>(
    () => (localStorage.getItem('cv-source') as Source | null) ?? (touch ? 'device' : 'usb'),
  )
  const [deviceLive, setDeviceLive] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [marks, setMarks] = useState(true)
  const deviceCam = useRef<DeviceCameraHandle>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const resultRef = useRef<HTMLElement>(null)
  const idRef = useRef(0)

  useEffect(() => {
    let alive = true
    const tick = () =>
      getStatus()
        .then((s) => alive && (setStatus(s), setOffline(false)))
        .catch(() => alive && setOffline(true))
    tick()
    const t = setInterval(tick, 3000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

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
      setMarks(true)
      // En pantallas angostas el resultado queda debajo: se baja hasta él.
      if (matchMedia('(max-width: 1023px)').matches)
        requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    },
    [],
  )

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) toast.warning('La Pi sigue con el análisis anterior. Espera un momento.')
    else if (e instanceof ApiError && e.status === 503) toast.error('La webcam no responde. Revisa el cable USB o usa la cámara del celular.')
    else if (e instanceof ApiError && e.status === 413) toast.error('La foto es demasiado grande (máx. 15 MB).')
    else if (e instanceof TypeError) toast.error('No hay conexión con la Raspberry Pi. ¿Estás en la misma red Wi‑Fi?')
    else toast.error(e instanceof Error ? e.message : 'No se pudo analizar la foto.')
  }

  const runCamera = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await analyzeCamera(conf)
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
        const r = await analyzeUpload(photo, conf)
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
    setBusy(true)
    try {
      const photo = await preparePhoto(file)
      await upload(photo, file.name && !/^image\.\w+$/i.test(file.name) ? file.name : 'Foto del celular')
    } finally {
      setBusy(false)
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
  const canAnalyze = source === 'usb' ? cameraOnline : deviceLive
  const expand = <ExpandButton expanded={expanded} onClick={() => setExpanded((v) => !v)} />

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="min-h-dvh gap-0 bg-background">
      <Toaster theme="light" position="top-center" richColors />

      <header className="sticky top-0 z-30 border-b bg-card">
        <div className="mx-auto flex max-w-[110rem] items-center gap-6 px-4 py-2.5 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3d7a4b] to-[#1f4128] text-white shadow-sm">
              <Leaf className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 leading-tight">
              <h1 className="text-[1.3rem] font-bold tracking-tight">CoffeeVision</h1>
              <p className="truncate text-[0.82rem] text-muted-foreground max-sm:hidden">Daño en hojas de café, analizado en la Raspberry Pi</p>
            </div>
          </div>

          {/* Escritorio: pestañas arriba. Celular: barra fija abajo, como una app. */}
          <TabsList
            className="h-11 gap-1 rounded-xl bg-muted p-1 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:h-auto max-md:w-full max-md:justify-around max-md:rounded-none max-md:border-t max-md:bg-card max-md:px-2 max-md:pt-1.5 max-md:pb-[max(0.375rem,env(safe-area-inset-bottom))]"
          >
            <NavTab value="analizar" icon={ScanLine}>
              Analizar
            </NavTab>
            <NavTab value="modelo" icon={BrainCircuit}>
              Modelo
            </NavTab>
            <NavTab value="pi" icon={Cpu}>
              Raspberry Pi
            </NavTab>
          </TabsList>

          <StatusBadges status={status} offline={offline} onOpenPi={() => setTab('pi')} />
        </div>
      </header>

      <TabsContent value="analizar" className="text-base max-md:pb-24">
        <main className="mx-auto grid max-w-[110rem] gap-4 p-3 md:gap-5 md:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(24rem,34%)] lg:items-start">
          {/* ---------- Captura ---------- */}
          <section className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-sm md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[1.2rem] font-semibold tracking-tight">Tomar la foto</h2>
                <p className="text-[0.92rem] text-muted-foreground">
                  {source === 'usb'
                    ? 'Video de la webcam conectada a la Raspberry Pi.'
                    : touch
                      ? 'Video de la cámara de este celular.'
                      : 'Video de la cámara de este equipo.'}
                </p>
              </div>
              <SourceSwitch value={source} onChange={setSource} disabled={busy} />
            </div>

            <CameraStage
              expanded={expanded}
              onExpandedChange={setExpanded}
              analyzing={busy}
              canAnalyze={ready && canAnalyze}
              onAnalyze={source === 'usb' ? runCamera : runDevice}
              verdict={history[0] ? verdictOf(history[0]).text : null}
            >
              {source === 'usb' ? (
                <LiveView
                  src={status ? streamUrl(status) : null}
                  online={cameraOnline}
                  analyzing={busy}
                  expanded={expanded}
                  action={expand}
                />
              ) : (
                <DeviceCamera
                  handle={deviceCam}
                  analyzing={busy}
                  onReady={setDeviceLive}
                  httpsPort={status?.https_port ?? null}
                  expanded={expanded}
                  action={expand}
                />
              )}
            </CameraStage>

            <div className="flex flex-wrap items-center gap-3">
              {source === 'usb' || deviceLive || !touch ? (
                <Button
                  size="lg"
                  onClick={source === 'usb' ? runCamera : runDevice}
                  disabled={busy || !ready || !canAnalyze}
                  className="h-12 gap-2.5 rounded-xl px-5 text-[1.05rem] font-semibold max-sm:flex-1"
                >
                  {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <ScanLine className="size-5" aria-hidden />}
                  {busy ? 'Analizando…' : 'Analizar hoja'}
                  {!busy && !touch && (
                    <Kbd className="ml-1 h-6 bg-primary-foreground/20 px-1.5 text-[0.8rem] text-primary-foreground">Espacio</Kbd>
                  )}
                </Button>
              ) : (
                // Celular sin video en vivo (p. ej. entró por http://): la cámara nativa sí funciona.
                <Button
                  size="lg"
                  onClick={() => cameraInput.current?.click()}
                  disabled={busy || !ready || offline}
                  className="h-12 flex-1 gap-2.5 rounded-xl px-5 text-[1.05rem] font-semibold sm:flex-none"
                >
                  {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Camera className="size-5" aria-hidden />}
                  {busy ? 'Analizando…' : 'Tomar foto'}
                </Button>
              )}
              <Button
                size="lg"
                variant="outline"
                onClick={() => galleryInput.current?.click()}
                disabled={busy || !ready || offline}
                className="h-12 gap-2 rounded-xl px-4 text-[1.05rem] max-sm:flex-1"
              >
                <ImageUp className="size-5" aria-hidden /> Subir foto
              </Button>
              {/* capture="environment": abre la cámara trasera del celular. Funciona por http://. */}
              <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} />
              <input ref={galleryInput} type="file" accept="image/*" className="hidden" onChange={onPick} />

              <ConfSlider conf={conf} setConf={setConf} />
            </div>
          </section>

          {/* ---------- Resultado ---------- */}
          <section
            ref={resultRef}
            className="flex min-w-0 scroll-mt-20 flex-col gap-4 rounded-2xl border bg-card p-4 shadow-sm md:p-5"
            aria-live="polite"
            aria-busy={busy}
          >
            {current ? (
              <>
                <div className="space-y-1.5">
                  <p className="flex items-center gap-2 text-[0.92rem] text-muted-foreground">
                    {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
                    {busy ? 'Analizando una foto nueva…' : originOf(current)}
                  </p>
                  <VerdictTitle key={current.id} a={current} />
                </div>
                <div className={`flex flex-col gap-5 transition-opacity ${busy ? 'opacity-40' : ''}`}>
                  {/* Solo se fija el ancho: el alto sale de la proporción de la foto, así nunca tapa lo de abajo. */}
                  <figure className="space-y-2">
                    <div className="relative mx-auto w-full" style={{ maxWidth: `calc(52dvh * ${aspectOf(current)})` }}>
                      <AnnotatedImage a={current} marks={marks} className="h-auto w-full" />
                      {current.detections.length > 0 && (
                        <button
                          onClick={() => setMarks((m) => !m)}
                          aria-pressed={!marks}
                          className="absolute top-2.5 right-2.5 flex h-9 items-center gap-1.5 rounded-full bg-black/65 px-3 text-[0.85rem] font-medium text-white backdrop-blur-sm transition hover:bg-black/80"
                        >
                          {marks ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                          {marks ? 'Ocultar marcas' : 'Ver marcas'}
                        </button>
                      )}
                    </div>
                    <figcaption className="text-center text-[0.85rem] text-muted-foreground empty:hidden">
                      <MarksNote a={current} marks={marks} />
                    </figcaption>
                  </figure>
                  <Findings a={current} />
                  <TimingLine a={current} />
                </div>
                {history.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto border-t pt-4">
                    {history.map((h) => {
                      const on = h.id === selected
                      return (
                        <button
                          key={h.id}
                          onClick={() => setSelected(h.id)}
                          aria-pressed={on}
                          aria-label={`${verdictOf(h).text}, ${h.at.toLocaleTimeString('es-CO')}`}
                          className={`relative size-14 shrink-0 overflow-hidden rounded-lg transition-opacity ${on ? '' : 'opacity-55 hover:opacity-100'}`}
                        >
                          <AnnotatedImage a={h} compact className="size-full rounded-none" />
                          <span className="absolute inset-x-0 bottom-0 h-1" style={{ background: verdictOf(h).color }} />
                          {/* Borde por dentro: un ring por fuera lo recorta el contenedor con scroll. */}
                          <span
                            aria-hidden
                            className={`pointer-events-none absolute inset-0 rounded-lg ring-inset ${on ? 'ring-[3px] ring-primary' : 'ring-1 ring-black/10'}`}
                          />
                        </button>
                      )
                    })}
                  </div>
                )}
              </>
            ) : (
              <EmptyResult ready={ready || !status} source={source} touch={touch} />
            )}
          </section>
        </main>
      </TabsContent>

      <TabsContent value="modelo" className="text-base max-md:pb-24">
        <ModelPanel />
      </TabsContent>
      <TabsContent value="pi" className="text-base max-md:pb-24">
        <PiPanel status={status} />
      </TabsContent>
    </Tabs>
  )
}

function NavTab({ value, icon: Icon, children }: { value: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <TabsTrigger
      value={value}
      className="h-full gap-2 rounded-lg px-4 text-[0.95rem] max-md:flex-col max-md:gap-0.5 max-md:px-2 max-md:py-1.5 max-md:text-[0.75rem] max-md:data-active:bg-accent max-md:data-active:shadow-none"
    >
      <Icon className="size-[1.1rem] max-md:size-5" aria-hidden />
      {children}
    </TabsTrigger>
  )
}

function SourceSwitch({ value, onChange, disabled }: { value: Source; onChange: (s: Source) => void; disabled: boolean }) {
  const opts: { id: Source; label: string; icon: LucideIcon }[] = [
    { id: 'usb', label: 'Webcam de la Pi', icon: Webcam },
    { id: 'device', label: 'Mi cámara', icon: Smartphone },
  ]
  return (
    <div role="radiogroup" aria-label="Fuente de la foto" className="flex rounded-xl bg-muted p-1 max-sm:w-full">
      {opts.map(({ id, label, icon: Icon }) => {
        const on = value === id
        return (
          <button
            key={id}
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(id)}
            className={`flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-[0.92rem] font-medium whitespace-nowrap transition-all disabled:opacity-50 max-sm:flex-1 ${
              on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </button>
        )
      })}
    </div>
  )
}

function ConfSlider({ conf, setConf }: { conf: number; setConf: (v: number) => void }) {
  return (
    <div className="ml-auto flex min-w-0 flex-[1_1_15rem] items-center gap-3 max-sm:ml-0 max-sm:basis-full lg:max-w-[22rem]">
      <span id="conf-label" className="text-[0.92rem] whitespace-nowrap text-muted-foreground">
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
    <span
      className={`size-2 rounded-full ${{ ok: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', idle: 'bg-zinc-300' }[tone]}`}
      aria-hidden
    />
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
