import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BrainCircuit, Camera, Cpu, ImageUp, LoaderCircle, ScanLine, Smartphone, Webcam } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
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
import { ResultBody } from '@/components/ResultBody'
import { AnnotatedImage, EmptyResult, verdictOf } from '@/components/ResultView'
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
import { useMedia } from '@/lib/useMedia'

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
  // Celular y tableta: la cámara ocupa toda la pantalla y el resultado sube encima.
  const compact = !useMedia('(min-width: 1024px)')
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
  const [resultOpen, setResultOpen] = useState(false)
  const deviceCam = useRef<DeviceCameraHandle>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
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
      setResultOpen(true)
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
    setResultOpen(false)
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
  const canPick = !busy && ready && !offline
  // Celular sin video en vivo (p. ej. entró por http://): la cámara nativa sí funciona.
  const shootMode = source === 'device' && !deviceLive && touch ? 'photo' : 'live'
  const canShoot = ready && (source === 'usb' ? cameraOnline : shootMode === 'photo' ? canPick : deviceLive)
  const shoot = () => {
    if (source === 'usb') runCamera()
    else if (shootMode === 'photo') cameraInput.current?.click()
    else runDevice()
  }
  const dark = compact || expanded
  const switcher = <SourceSwitch value={source} onChange={setSource} disabled={busy} dark={dark} />
  const slider = <ConfSlider conf={conf} setConf={setConf} />
  const toaster = <Toaster theme="light" position="top-center" richColors />
  // La foto toma el alto que sobra, para que el resultado quepa sin scroll (lo demás, en rem).
  const rows = new Set(current?.detections.map((d) => d.class_id)).size || 1
  const restRem = 22.5 + 3.3 * rows + (history.length > 1 ? 5.5 : 0)
  const body = (photoHeight: string) =>
    current && <ResultBody a={current} busy={busy} history={history} onSelect={setSelected} photoHeight={photoHeight} />

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="h-dvh gap-0 overflow-hidden bg-background">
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

      {/* Una sola pantalla, sin scroll: la cámara toma el alto que sobre. */}
      <TabsContent value="analizar" className="min-h-0 text-base max-md:pb-(--nav)">
        <main className="mx-auto flex h-full max-w-[110rem] flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(24rem,34%)] lg:gap-5 lg:overflow-y-auto lg:p-4">
          {/* ---------- Captura ---------- */}
          <section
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
                <LiveView src={status ? streamUrl(status) : null} online={cameraOnline} analyzing={busy} />
              ) : (
                <DeviceCamera handle={deviceCam} analyzing={busy} onReady={setDeviceLive} httpsPort={status?.https_port ?? null} />
              )}
            </CameraStage>

            {!compact && (
              <div className="flex shrink-0 items-center gap-3">
                <Button
                  size="lg"
                  onClick={shoot}
                  disabled={busy || !canShoot}
                  className="h-13 flex-1 gap-2.5 rounded-xl px-6 text-[1.15rem] font-semibold"
                >
                  {busy ? (
                    <LoaderCircle className="size-5 animate-spin" aria-hidden />
                  ) : shootMode === 'photo' ? (
                    <Camera className="size-5" aria-hidden />
                  ) : (
                    <ScanLine className="size-5" aria-hidden />
                  )}
                  {busy ? 'Analizando…' : shootMode === 'photo' ? 'Tomar foto' : 'Analizar hoja'}
                  {!busy && !touch && (
                    <Kbd className="ml-1 h-6 bg-primary-foreground/20 px-1.5 text-[0.8rem] text-primary-foreground">Espacio</Kbd>
                  )}
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => galleryInput.current?.click()}
                  disabled={!canPick}
                  className="h-13 gap-2 rounded-xl px-5 text-[1.05rem]"
                >
                  <ImageUp className="size-5" aria-hidden /> Subir foto
                </Button>
              </div>
            )}
            {/* capture="environment": abre la cámara trasera del celular. Funciona por http://. */}
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} />
            <input ref={galleryInput} type="file" accept="image/*" className="hidden" onChange={onPick} />
          </section>

          {/* ---------- Resultado (en celular sube sobre la cámara) ---------- */}
          {!compact && (
            <section
              className="min-h-0 min-w-0 overflow-y-auto rounded-2xl border bg-card p-5 shadow-sm"
              aria-label="Resultado"
              aria-live="polite"
              aria-busy={busy}
            >
              {body(`max(11rem, 100dvh - ${restRem}rem)`) ?? <EmptyResult ready={ready || !status} source={source} touch={touch} />}
            </section>
          )}
        </main>
      </TabsContent>

      <TabsContent value="modelo" className="min-h-0 overflow-y-auto text-base max-md:pb-(--nav)">
        <ModelPanel />
      </TabsContent>
      <TabsContent value="pi" className="min-h-0 overflow-y-auto text-base max-md:pb-(--nav)">
        <PiPanel status={status} />
      </TabsContent>
    </Tabs>
  )
}

/** Último resultado, junto al botón de disparo: lo vuelve a abrir. */
function LastThumb({ a, onClick }: { a: Analysis; onClick: () => void }) {
  const v = verdictOf(a)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Ver el último resultado: ${v.text}`}
      className="flex flex-col items-center gap-1 text-[0.8rem] font-medium text-white/80 outline-none focus-visible:[&>span]:ring-3"
    >
      <span className="block size-11 overflow-hidden rounded-xl border-2 ring-[#a9d3b3]" style={{ borderColor: v.color }}>
        <AnnotatedImage a={a} compact className="size-full rounded-none" />
      </span>
      Resultado
    </button>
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

function SourceSwitch({ value, onChange, disabled, dark }: { value: Source; onChange: (s: Source) => void; disabled: boolean; dark: boolean }) {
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
  return (
    <div role="radiogroup" aria-label="Fuente de la foto" className={`flex min-w-0 rounded-xl p-1 max-sm:w-full ${dark ? 'bg-white/12' : 'bg-muted'}`}>
      {opts.map(({ id, label, icon: Icon }) => {
        const on = value === id
        return (
          <button
            key={id}
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(id)}
            className={`flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-[0.92rem] font-medium whitespace-nowrap transition-all disabled:opacity-50 max-sm:flex-1 max-sm:gap-1.5 max-sm:px-1.5 ${
              on
                ? 'bg-card text-foreground shadow-sm'
                : dark
                  ? 'text-white/75 hover:text-white'
                  : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {label}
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
