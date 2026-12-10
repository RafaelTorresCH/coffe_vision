import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Images, Maximize2, QrCode, Settings2, TriangleAlert } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { QRCodeSVG } from 'qrcode.react'
import { LogoMark, LogoWord } from '@/components/Logo'
import { AnimatedNumber, Swap } from '@/components/Motion'
import { getStatus, type Status } from '@/lib/api'
import { rise, soft, stagger } from '@/lib/motion'

/*
 * Pantalla para el video beam (?proyector=1): los dos QR para entrar a la demo y las hojas que
 * la gente va a escanear. Se maneja como una presentación: flechas, o el control de diapositivas.
 * Fondo claro a propósito: sobre oscuro, la cámara del celular quema el blanco del QR.
 */

interface Config {
  ssid: string
  /** Vacía: red abierta. */
  password: string
  /** Vacía: la misma dirección con la que se abrió esta página. */
  url: string
}

const KEY = 'cv-proyector-2'
/** La red de la demo: es la misma que crea scripts/red-demo.sh. Se puede cambiar en «Red y dirección». */
const DEFAULTS: Config = { ssid: 'demo_coffeevision', password: 'coffeevision123', url: 'http://coffeevision.lan' }

function loadConfig(): Config {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

/** Formato estándar de QR de Wi-Fi; estos caracteres van con barra. */
const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1')
const wifiCode = (c: Config) =>
  c.password ? `WIFI:T:WPA;S:${esc(c.ssid)};P:${esc(c.password)};;` : `WIFI:T:nopass;S:${esc(c.ssid)};;`

function pageUrl(c: Config): URL {
  const raw = c.url.trim()
  try {
    if (raw) return new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`)
  } catch {
    /* dirección mal escrita: se usa la actual */
  }
  return new URL('/', location.origin)
}

function pageCode(c: Config) {
  const u = pageUrl(c)
  u.searchParams.set('demo', '1')
  return u.href
}

const isLocal = (u: URL) => /^(localhost|127\.|\[::1\])/.test(u.hostname)

export default function Projector() {
  const [config, setConfig] = useState(loadConfig)
  // Hasta que alguien guarde los datos de la red, no se sabe si tiene clave.
  const [configured, setConfigured] = useState(() => localStorage.getItem(KEY) !== null)
  const [photos, setPhotos] = useState<{ url: string; name: string }[]>([])
  // 0: los QR. De 1 en adelante, una hoja por diapositiva.
  const [slide, setSlide] = useState(0)
  const [settings, setSettings] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [offline, setOffline] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const idle = useIdle(3000) && !settings

  useEffect(() => {
    document.title = 'CoffeeVision en el proyector'
    let alive = true
    const tick = () =>
      getStatus()
        .then((s) => alive && (setStatus(s), setOffline(false)))
        .catch(() => alive && setOffline(true))
    tick()
    const t = setInterval(tick, 2000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

  const last = photos.length
  const go = useCallback((to: number) => setSlide(Math.max(0, Math.min(last, to))), [last])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.altKey || e.metaKey) return
      if (['ArrowRight', 'PageDown'].includes(e.key)) go(slide + 1)
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) go(slide - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key.toLowerCase() === 'f') toggleFullscreen()
      else if (e.key === 'Escape') setSettings(false)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [slide, go])

  const onPick = (files: FileList | null) => {
    if (!files?.length) return
    photos.forEach((p) => URL.revokeObjectURL(p.url))
    const next = [...files].map((f) => ({ url: URL.createObjectURL(f), name: f.name }))
    setPhotos(next)
    setSlide(1)
  }

  const save = (c: Config) => {
    setConfig(c)
    setConfigured(true)
    localStorage.setItem(KEY, JSON.stringify(c))
    setSettings(false)
  }

  const photo = slide > 0 ? photos[slide - 1] : null
  return (
    <div
      className={`grid min-h-dvh grid-cols-1 bg-background lg:h-dvh lg:grid-cols-[minmax(0,1fr)_27vw] lg:overflow-hidden ${idle ? 'cursor-none' : ''}`}
    >
      <h1 className="sr-only">CoffeeVision: cómo entrar a la demo</h1>

      <main className="relative flex min-h-0 min-w-0 flex-col p-[2.4vw]">
        <AnimatePresence mode="wait" initial={false}>
          {photo ? (
            <motion.img
              key={photo.url}
              src={photo.url}
              alt="Hoja de café para fotografiar con el celular"
              className="min-h-0 w-full flex-1 object-contain"
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.03 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
            />
          ) : (
            <motion.div
              key="entrar"
              variants={stagger}
              initial="hidden"
              animate="show"
              exit={{ opacity: 0 }}
              className="m-auto grid w-full place-items-center gap-[3vw] lg:grid-cols-2"
            >
              <Step n={1} title="Conéctate al Wi-Fi" code={wifiCode(config)} codeLabel="QR para conectarse a la red Wi-Fi">
                <p className="text-[1.9rem] leading-tight font-bold break-all">{config.ssid}</p>
                {configured || config.password ? (
                  <p className="text-[1.15rem] leading-snug text-muted-foreground">
                    {config.password ? (
                      <>
                        Clave: <span className="font-semibold text-foreground">{config.password}</span>.{' '}
                      </>
                    ) : (
                      'No tiene clave. '
                    )}
                    Si avisa que no hay internet, sigue conectado.
                  </p>
                ) : (
                  <Warning>Falta la clave de la red. Escríbela en «Red y dirección».</Warning>
                )}
              </Step>
              <Step n={2} title="Abre la página" code={pageCode(config)} codeLabel="QR para abrir la página">
                <PageHelp url={pageUrl(config)} />
              </Step>
            </motion.div>
          )}
        </AnimatePresence>

        <Controls hidden={idle}>
          <Control icon={QrCode} label="QR para entrar" on={slide === 0} onClick={() => go(0)} />
          {last > 0 && (
            <>
              <Control icon={ChevronLeft} label="Hoja anterior" compact onClick={() => go(slide - 1)} disabled={slide === 0} />
              <span className="min-w-16 text-center text-[0.95rem] tabular-nums" aria-live="polite">
                {slide === 0 ? `${last} hojas` : `${slide} de ${last}`}
              </span>
              <Control icon={ChevronRight} label="Hoja siguiente" compact onClick={() => go(slide + 1)} disabled={slide === last} />
            </>
          )}
          <Control icon={Images} label={last ? 'Cambiar hojas' : 'Cargar fotos de hojas'} onClick={() => picker.current?.click()} />
          <span className="max-lg:hidden">
            <Control icon={Settings2} label="Red y dirección" on={settings} onClick={() => setSettings((s) => !s)} />
          </span>
          <Control icon={Maximize2} label="Pantalla completa" compact onClick={toggleFullscreen} />
        </Controls>
        {settings && <SettingsPanel config={config} onSave={save} onClose={() => setSettings(false)} />}
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            onPick(e.target.files)
            e.target.value = ''
          }}
        />
      </main>

      <aside className="flex min-h-0 flex-col justify-between gap-[2vh] bg-primary p-[2.2vw] text-primary-foreground">
        <div className="space-y-[1.4vh]">
          {/* El ojo se abre otra vez con cada foto que alguien analiza. */}
          <LogoMark key={status?.analyses ?? 0} className={`-ml-[0.6vw] transition-[width] duration-500 ${photo ? 'w-[5.5vw]' : 'w-[10vw]'} max-lg:w-24`} />
          <LogoWord className="h-auto w-[15vw] text-[#dcebc9] max-lg:w-52" />
        </div>

        {photo ? (
          <div className="grid min-h-0 gap-[2.2vh]">
            <MiniQr label={`1. Wi-Fi ${config.ssid}`} code={wifiCode(config)} />
            <MiniQr label="2. Abre la página" code={pageCode(config)} />
          </div>
        ) : (
          <div className="space-y-[1.2vh]">
            <h2 className="flex items-center gap-3 text-[2.1rem] leading-[1.1] font-bold tracking-tight">
              <Num n={3} inverse /> Tómale foto a la hoja
            </h2>
            <p className="text-[1.3rem] leading-snug text-[#e6f0dc]">En segundos sabes si tiene roya, coco o minador.</p>
          </div>
        )}

        <Counter status={status} offline={offline} />
      </aside>
    </div>
  )
}

function Num({ n, inverse }: { n: number; inverse?: boolean }) {
  return (
    <span
      className={`flex size-[1.5em] shrink-0 items-center justify-center rounded-full text-[0.85em] leading-none tabular-nums ${
        inverse ? 'bg-[#f2b84b] text-[#1d3a24]' : 'bg-primary text-primary-foreground'
      }`}
    >
      {n}
    </span>
  )
}

function Step({ n, title, code, codeLabel, children }: { n: number; title: string; code: string; codeLabel: string; children: ReactNode }) {
  return (
    <motion.section variants={rise} className="flex w-[min(54vh,31vw)] flex-col gap-[1.8vh] max-lg:w-full max-lg:max-w-[26rem]">
      <h2 className="flex items-center gap-3 text-[2.1rem] leading-[1.1] font-bold tracking-tight whitespace-nowrap">
        <Num n={n} /> {title}
      </h2>
      <div className="overflow-hidden rounded-2xl border bg-white">
        <QRCodeSVG value={code} title={codeLabel} level="M" marginSize={4} className="block h-auto w-full" />
      </div>
      <div className="min-h-[7.5rem] space-y-1">{children}</div>
    </motion.section>
  )
}

/** Aviso para quien presenta. */
function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 text-[1.15rem] leading-snug font-semibold text-red-700" role="alert">
      <TriangleAlert className="mt-0.5 size-6 shrink-0" aria-hidden /> {children}
    </p>
  )
}

function PageHelp({ url }: { url: URL }) {
  if (isLocal(url))
    return <Warning>Esta dirección solo abre en este computador. Cámbiala en «Red y dirección».</Warning>
  return (
    <>
      <p className="text-[1.9rem] leading-tight font-bold break-all">{url.host}</p>
      <p className="text-[1.15rem] leading-snug text-muted-foreground">
        {url.protocol === 'https:' ? (
          <>Si avisa que no es segura, toca «Mostrar detalles» o «Avanzado» y continúa.</>
        ) : (
          <>Toca «Acepto» y se abre la cámara.</>
        )}
      </p>
    </>
  )
}

function MiniQr({ label, code }: { label: string; code: string }) {
  return (
    <figure className="space-y-[0.6vh]">
      <div className="w-[min(22vh,17vw)] overflow-hidden rounded-xl bg-white max-lg:w-48">
        <QRCodeSVG value={code} title={label} level="M" marginSize={4} className="block h-auto w-full" />
      </div>
      <figcaption className="text-[1.1rem] leading-tight font-semibold break-words">{label}</figcaption>
    </figure>
  )
}

/** Cuántas fotos lleva la Pi, en vivo. */
function Counter({ status, offline }: { status: Status | null; offline: boolean }) {
  if (offline) return <p className="text-[1.2rem] font-semibold text-[#f2b84b]">Sin conexión con la Raspberry Pi</p>
  if (!status) return <p className="text-[1.2rem] text-[#dcebc9]">Conectando con la Raspberry Pi…</p>
  const waiting = status.waiting ?? 0
  return (
    <div>
      <p className="text-[4rem] leading-none font-bold tabular-nums">
        <AnimatedNumber value={status.analyses} format={(v) => String(Math.round(v))} />
      </p>
      <p className="mt-1 text-[1.2rem] text-[#dcebc9]">{status.analyses === 1 ? 'foto analizada' : 'fotos analizadas'}</p>
      <p className="mt-1 h-[1.8rem] text-[1.1rem] font-semibold text-[#f2b84b]" aria-live="polite">
        <Swap id={waiting} className="block">
          {waiting > 0 ? `${waiting} en la fila` : ''}
        </Swap>
      </p>
    </div>
  )
}

/** Barra para quien presenta: se esconde con el mouse quieto, pero sigue al alcance del teclado. */
function Controls({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return (
    <div
      className={`absolute bottom-[1.2vw] left-[2.4vw] z-10 flex max-w-[95.2vw] flex-wrap items-center gap-1 rounded-2xl border bg-card p-1.5 shadow-lg transition-opacity duration-300 focus-within:opacity-100 ${
        hidden ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {children}
    </div>
  )
}

function Control({
  icon: Icon,
  label,
  onClick,
  on,
  compact,
  disabled,
}: {
  icon: typeof QrCode
  label: string
  onClick: () => void
  on?: boolean
  compact?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={`flex h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-3 text-[0.95rem] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-35 ${
        on ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'
      }`}
    >
      <Icon className="size-5 shrink-0" aria-hidden />
      {!compact && label}
    </button>
  )
}

function SettingsPanel({ config, onSave, onClose }: { config: Config; onSave: (c: Config) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(config)
  const field = (key: keyof Config, label: string, hint: string, placeholder = '') => (
    <label className="block space-y-1">
      <span className="text-[1rem] font-semibold">{label}</span>
      <input
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="h-11 w-full rounded-xl border bg-background px-3 text-[1rem] outline-none focus-visible:ring-3 focus-visible:ring-ring"
      />
      <span className="block text-[0.88rem] text-muted-foreground">{hint}</span>
    </label>
  )
  return (
    <motion.form
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={soft}
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ ssid: draft.ssid.trim() || DEFAULTS.ssid, password: draft.password, url: draft.url.trim() })
      }}
      className="absolute bottom-[calc(1.2vw+4.5rem)] left-[2.4vw] z-20 w-[26rem] max-w-[calc(100%-4.8vw)] space-y-4 rounded-2xl border bg-card p-5 shadow-xl"
    >
      {field('ssid', 'Nombre de la red Wi-Fi', 'Tal cual aparece en el celular, con mayúsculas y todo.')}
      {field('password', 'Clave', 'Déjala vacía si la red es abierta. Se muestra en pantalla.')}
      {field('url', 'Dirección de la página', 'Vacía usa la misma con la que abriste esta pantalla.', location.origin)}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-11 rounded-xl px-4 font-medium hover:bg-muted">
          Cancelar
        </button>
        <button type="submit" className="h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary/90">
          Guardar
        </button>
      </div>
    </motion.form>
  )
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else document.documentElement.requestFullscreen?.().catch(() => {})
}

/** true cuando el mouse lleva un rato quieto. */
function useIdle(ms: number) {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    let t = window.setTimeout(() => setIdle(true), ms)
    const wake = () => {
      setIdle(false)
      clearTimeout(t)
      t = window.setTimeout(() => setIdle(true), ms)
    }
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', wake)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', wake)
    }
  }, [ms])
  return idle
}
