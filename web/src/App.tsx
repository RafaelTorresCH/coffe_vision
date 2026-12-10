import { useCallback, useEffect, useRef, useState } from 'react'
import { ImageUp, LoaderCircle, ScanLine } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LiveView } from '@/components/LiveView'
import { AnnotatedImage, EmptyResult, Findings, Timing } from '@/components/ResultView'
import { ModelPanel } from '@/components/ModelPanel'
import { PiPanel } from '@/components/PiPanel'
import {
  analyzeCamera,
  analyzeUpload,
  ApiError,
  CLASSES,
  getStatus,
  pct,
  STREAM_PATH,
  type Analysis,
  type AnalysisResult,
  type Status,
} from '@/lib/api'

const HISTORY = 8

function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = reject
    img.src = url
  })
}

export default function App() {
  const [status, setStatus] = useState<Status | null>(null)
  const [offline, setOffline] = useState(false)
  const [tab, setTab] = useState('analizar')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<Analysis[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [conf, setConf] = useState(() => Number(localStorage.getItem('cv-conf') ?? 0.25))
  const [expanded, setExpanded] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const idRef = useRef(0)
  const resultRef = useRef<HTMLElement>(null)
  const scrolledRef = useRef(0)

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

  const finish = useCallback(async (r: AnalysisResult, imageUrl: string, fileName?: string) => {
    const { w, h } = await imageSize(imageUrl)
    const a: Analysis = { ...r, id: ++idRef.current, at: new Date(), imageUrl, imageWidth: w, imageHeight: h, fileName }
    setHistory((hs) => {
      const next = [a, ...hs].slice(0, HISTORY)
      for (const old of hs.slice(HISTORY - 1)) if (old.imageUrl.startsWith('blob:')) URL.revokeObjectURL(old.imageUrl)
      return next
    })
    setSelected(a.id)
    const n = r.detections.length
    toast.success(n === 0 ? 'Análisis listo: sin daño visible' : `Análisis listo: ${n === 1 ? '1 hallazgo' : `${n} hallazgos`}`)
  }, [])

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) toast.warning('Ya hay un análisis en curso. Espera un segundo.')
    else toast.error(e instanceof Error ? e.message : 'No se pudo analizar')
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

  const runUpload = async (file: File) => {
    if (busy) return
    setBusy(true)
    const url = URL.createObjectURL(file)
    try {
      const r = await analyzeUpload(file, conf)
      await finish(r, url, file.name)
    } catch (e) {
      URL.revokeObjectURL(url)
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  // Barra espaciadora = Analizar hoja (cómodo para presentar).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.code !== 'Space' || tab !== 'analizar' || el.closest('button, input, a, [role="slider"], [role="tab"]')) return
      e.preventDefault()
      runCamera()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [runCamera, tab])

  // En pantallas de una columna el resultado queda debajo del video: se baja hasta él
  // al terminar cada análisis (no en pantalla completa; al salir de ella, sí).
  useEffect(() => {
    const newest = history[0]?.id
    if (!newest || expanded || selected !== newest || scrolledRef.current === newest) return
    scrolledRef.current = newest
    if (!window.matchMedia('(min-width: 1280px)').matches)
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [history, selected, expanded])

  const current = history.find((h) => h.id === selected) ?? null
  const cameraOnline = Boolean(status?.camera.online)
  const ready = Boolean(status?.model_ready)

  return (
    <div className="min-h-dvh">
      <Toaster theme="light" position="top-center" richColors />
      <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="gap-0">
        <header className="border-b border-border bg-background">
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-8 gap-y-2 px-4 pt-3 pb-2 sm:px-8 lg:py-3">
            <div className="flex items-baseline gap-3">
              <h1 className="font-[family-name:var(--font-stencil)] text-[30px] leading-none tracking-[0.02em] text-leaf">
                CoffeeVision
              </h1>
              <span className="hidden text-[14px] text-muted-foreground md:inline">daño en hojas de café, en el borde</span>
            </div>
            <TabsList variant="line" className="order-3 h-11 w-full lg:order-none lg:w-auto">
              <TabsTrigger value="analizar" className="px-3 text-[15px] sm:px-4">
                Analizar
              </TabsTrigger>
              <TabsTrigger value="modelo" className="px-3 text-[15px] sm:px-4">
                Modelo
              </TabsTrigger>
              <TabsTrigger value="pi" className="px-3 text-[15px] sm:px-4">
                Raspberry Pi
              </TabsTrigger>
            </TabsList>
            <StatusLine status={status} offline={offline} onOpenPi={() => setTab('pi')} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-5 sm:px-8 sm:py-8">
          <TabsContent value="analizar">
            <div className="grid gap-8 xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,1fr)]">
              <section aria-label="Cámara">
                <LiveView
                  src={status ? (status.stream_path ?? STREAM_PATH) : null}
                  online={cameraOnline}
                  analyzing={busy}
                  expanded={expanded}
                  onExpandedChange={setExpanded}
                  onAnalyze={runCamera}
                  canAnalyze={ready && cameraOnline}
                  verdict={history[0] ? `${summary(history[0])} · ${pct(history[0].conf)} mín.` : null}
                />
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Button
                    size="lg"
                    onClick={runCamera}
                    disabled={busy || !ready || !cameraOnline}
                    className="h-14 flex-1 rounded-md px-7 text-[17px] font-semibold sm:flex-none"
                  >
                    {busy ? <LoaderCircle className="size-5 animate-spin" /> : <ScanLine className="size-5" />}
                    {busy ? 'Analizando…' : 'Analizar hoja'}
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => fileRef.current?.click()}
                    disabled={busy || !ready}
                    className="h-14 rounded-md px-5 text-[16px]"
                  >
                    <ImageUp className="size-5" /> Subir foto
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) runUpload(f)
                      e.target.value = ''
                    }}
                  />
                  <div className="flex w-full items-center gap-4 sm:ml-auto sm:w-auto sm:max-w-xs sm:min-w-56 sm:flex-1">
                    <label id="conf-label" className="text-[14px] whitespace-nowrap text-muted-foreground">
                      Confianza mínima
                    </label>
                    <Slider
                      aria-labelledby="conf-label"
                      min={5}
                      max={90}
                      step={5}
                      value={[Math.round(conf * 100)]}
                      onValueChange={(v) => setConf((Array.isArray(v) ? v[0] : v) / 100)}
                    />
                    <span className="w-12 shrink-0 text-right text-[14px] font-medium whitespace-nowrap tabular-nums">{pct(conf)}</span>
                  </div>
                </div>
                {!ready && status && (
                  <p className="mt-3 text-[14px] text-muted-foreground">Cargando el modelo en la Pi…</p>
                )}
              </section>

              <section ref={resultRef} aria-label="Resultado" aria-live="polite" className="min-w-0 scroll-mt-3">
                {current ? (
                  <div className="space-y-6">
                    <ResultHeading a={current} />
                    <AnnotatedImage key={current.id} a={current} maxVh={46} />
                    <Findings a={current} />
                    <Timing a={current} />
                  </div>
                ) : (
                  <EmptyResult />
                )}
              </section>
            </div>

            {history.length > 1 && (
              <section className="mt-10" aria-label="Análisis anteriores">
                <h2 className="text-[16px] font-semibold">Análisis de esta sesión</h2>
                <ol className="mt-3 flex gap-3 overflow-x-auto pb-2">
                  {history.map((h) => (
                    <li key={h.id} className="shrink-0">
                      <button
                        onClick={() => setSelected(h.id)}
                        aria-pressed={h.id === selected}
                        className={`block w-36 overflow-hidden rounded-md text-left ring-offset-2 ring-offset-background transition ${
                          h.id === selected ? 'ring-2 ring-primary' : 'ring-1 ring-border hover:ring-primary/60'
                        }`}
                      >
                        <AnnotatedImage a={h} />
                        <span className="block bg-card px-2.5 py-1.5 text-[12px] leading-tight">
                          <span className="font-medium">{summary(h)}</span>
                          <span className="block text-muted-foreground tabular-nums">
                            {h.at.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </TabsContent>

          <TabsContent value="modelo">
            <ModelPanel />
          </TabsContent>
          <TabsContent value="pi">
            <PiPanel status={status} />
          </TabsContent>
        </main>
      </Tabs>
    </div>
  )
}

function summary(a: Analysis) {
  if (a.detections.length === 0) return 'Sin daño visible'
  const names = [...new Set(a.detections.map((d) => CLASSES[d.class_id]?.label ?? d.class_name))]
  return names.join(', ')
}

function ResultHeading({ a }: { a: Analysis }) {
  const top = a.detections[0]
  const title = top ? `${CLASSES[top.class_id]?.label ?? top.class_name} detectada` : 'Sin daño visible'
  const origin = a.source === 'camera' ? 'Foto de la cámara, recorte central' : `Foto subida: ${a.fileName ?? 'imagen'}`
  return (
    <div>
      <p className="text-[14px] text-muted-foreground">{origin}</p>
      <h2 className="mt-1 text-[26px] leading-tight font-semibold tracking-[-0.01em] sm:text-[32px]">
        {title}
        {a.detections.length > 1 && (
          <span className="ml-3 align-middle text-[16px] font-medium text-muted-foreground">
            {a.detections.length} zonas marcadas
          </span>
        )}
      </h2>
    </div>
  )
}

function StatusLine({ status, offline, onOpenPi }: { status: Status | null; offline: boolean; onOpenPi: () => void }) {
  const dot = (ok: boolean | null) => (
    <span
      className={`size-2.5 rounded-full ${ok === null ? 'bg-muted-foreground/40' : ok ? 'bg-[#3f8f4e]' : 'bg-destructive'}`}
      aria-hidden
    />
  )
  if (offline)
    return (
      <p className="ml-auto flex items-center gap-2 text-[14px] text-destructive">
        {dot(false)} Sin conexión con la Raspberry Pi
      </p>
    )
  const s = status?.system
  const power = s ? !(s.undervoltage_now || s.undervoltage_seen) : null
  return (
    <button
      onClick={onOpenPi}
      className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-2 py-1 text-[14px] text-muted-foreground hover:bg-secondary"
    >
      <span className="flex items-center gap-2">
        {dot(status ? status.camera.online : null)} Cámara
      </span>
      <span className="flex items-center gap-2">
        {dot(status ? status.model_ready : null)} Modelo
      </span>
      <span className="flex items-center gap-2">
        {dot(power)} {power === false ? 'Fuente débil' : 'Energía'}
      </span>
      {s?.temp_c != null && <span className="tabular-nums">{s.temp_c.toFixed(0)} °C</span>}
    </button>
  )
}
