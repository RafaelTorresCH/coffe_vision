import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { CircleCheck, ScanSearch, TriangleAlert } from 'lucide-react'
import { motion } from 'motion/react'
import { AnimatedNumber } from '@/components/Motion'
import { bouncy, slideIn, stagger } from '@/lib/motion'
import { Badge } from '@/components/ui/badge'
import { Kbd } from '@/components/ui/kbd'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { CLASSES, ms, pct, type Analysis } from '@/lib/api'

/** Zonas agrupadas por clase, de la más segura a la menos. */
function byClass(a: Analysis) {
  const m = new Map<number, { n: number; max: number }>()
  for (const d of a.detections) {
    const cur = m.get(d.class_id) ?? { n: 0, max: 0 }
    m.set(d.class_id, { n: cur.n + 1, max: Math.max(cur.max, d.confidence) })
  }
  return [...m.entries()].map(([cls, v]) => ({ cls, ...v })).sort((x, y) => y.max - x.max)
}

const label = (cls: number, fallback = '?') => CLASSES[cls]?.label ?? fallback
const color = (cls: number) => CLASSES[cls]?.color ?? 'var(--foreground)'
const zonas = (n: number) => (n === 1 ? '1 zona' : `${n} zonas`)

export function verdictOf(a: Analysis) {
  const top = byClass(a)[0]
  return top ? { text: label(top.cls), color: color(top.cls) } : { text: 'Sin daño visible', color: 'var(--sano)' }
}

export function originOf(a: Analysis) {
  const when = a.at.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })
  return a.source === 'camera' ? `Webcam de la Pi · ${when}` : `${a.fileName ?? 'Foto del celular'} · ${when}`
}

/** Ancho / alto de lo que se muestra (el recorte cuadrado o la foto entera). */
export const aspectOf = (a: Analysis) => (a.crop ? 1 : a.imageWidth / a.imageHeight)

type Rect = { x: number; y: number; w: number; h: number }

const area = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

let measurer: CanvasRenderingContext2D | null | undefined
/** Ancho real del texto con la fuente de la interfaz (estimar por número de letras se queda corto). */
function textWidth(text: string, font: number) {
  if (measurer === undefined) measurer = document.createElement('canvas').getContext('2d')
  if (!measurer) return text.length * font * 0.64
  measurer.font = `600 ${font}px "Geist Variable", system-ui, sans-serif`
  return measurer.measureText(text).width
}

/**
 * Coloca cada etiqueta donde menos estorbe: encima, debajo o dentro de su caja, alineada a
 * la izquierda o a la derecha. Las de mayor confianza (vienen primero) eligen antes.
 * Nunca se sale del cuadro visible.
 */
function placeLabels(boxes: Rect[], sizes: { w: number; h: number }[], frame: Rect, max: number): (Rect | null)[] {
  const placed: Rect[] = []
  return boxes.map((b, i) => {
    if (placed.length >= max) return null
    const { w, h } = sizes[i]
    const clamp = (x: number, y: number): Rect => ({
      x: Math.min(Math.max(x, frame.x), frame.x + frame.w - w),
      y: Math.min(Math.max(y, frame.y), frame.y + frame.h - h),
      w,
      h,
    })
    const options = [
      clamp(b.x, b.y - h), // encima, a la izquierda
      clamp(b.x + b.w - w, b.y - h), // encima, a la derecha
      clamp(b.x, b.y + b.h), // debajo, a la izquierda
      clamp(b.x + b.w - w, b.y + b.h), // debajo, a la derecha
      clamp(b.x, b.y), // dentro, arriba
    ]
    let best = options[0]
    let bestCost = Infinity
    let bestHitsLabel = true
    for (const o of options) {
      let cost = 0
      let hitsLabel = false
      for (const p of placed) {
        const ov = area(o, p)
        if (ov > 0) hitsLabel = true
        cost += ov * 4
      }
      boxes.forEach((other, j) => j !== i && (cost += area(o, other)))
      cost += area(o, b) * 0.5 // taparse a sí misma un poco
      if (cost < bestCost) {
        best = o
        bestCost = cost
        bestHitsLabel = hitsLabel
      }
    }
    // Si no hay sitio sin pisar otra etiqueta, esta zona se queda solo con su recuadro.
    if (bestHitsLabel) return null
    placed.push(best)
    return best
  })
}

/** Por encima de esto ya no se ponen etiquetas: solo recuadros finos (la roya puede dar cientos). */
const DENSE = 20
const MAX_LABELS = 8

/**
 * Foto analizada (solo el recorte que vio el modelo) con las cajas encima, en SVG.
 * Mide su alto por el viewBox: dale solo un ancho (w-full) y no se desborda.
 */
export function AnnotatedImage({
  a,
  compact = false,
  marks = true,
  className = '',
}: {
  a: Analysis
  compact?: boolean
  /** false: la foto limpia, sin recuadros ni etiquetas. */
  marks?: boolean
  className?: string
}) {
  const frame: Rect = a.crop
    ? { x: a.crop.x, y: a.crop.y, w: a.crop.size, h: a.crop.size }
    : { x: 0, y: 0, w: a.imageWidth, h: a.imageHeight }
  const long = Math.max(frame.w, frame.h)
  const dense = a.detections.length > DENSE
  const stroke = Math.max(1, long / (compact ? 120 : dense ? 520 : 300))
  const font = Math.max(12, long / 34)
  const ox = a.crop?.x ?? 0
  const oy = a.crop?.y ?? 0

  const boxes: Rect[] = a.detections.map(({ box: [x1, y1, x2, y2] }) => ({ x: x1 + ox, y: y1 + oy, w: x2 - x1, h: y2 - y1 }))
  const texts = a.detections.map((d) => `${label(d.class_id, d.class_name)} ${pct(d.confidence)}`)
  const pad = font * 0.45
  const labels =
    compact || dense || !marks
      ? []
      : placeLabels(
          boxes,
          texts.map((t) => ({ w: textWidth(t, font) + pad * 2, h: font * 1.45 })),
          frame,
          MAX_LABELS,
        )
  const animate = !compact && !dense

  return (
    <svg
      viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`}
      preserveAspectRatio={compact ? 'xMidYMid slice' : 'xMidYMid meet'}
      role="img"
      aria-label={`Foto analizada con ${zonas(a.detections.length)} marcadas`}
      className={`block overflow-hidden rounded-lg bg-zinc-950 ${className}`}
    >
      <image href={a.imageUrl} x={0} y={0} width={a.imageWidth} height={a.imageHeight} />
      {/* Primero todas las cajas, después todas las etiquetas: ninguna caja tapa una etiqueta. */}
      {marks &&
        boxes.map((b, i) => {
          const c = color(a.detections[i].class_id)
          return (
            <g key={i} className={animate ? 'pin-in' : undefined} style={animate ? { animationDelay: `${450 + i * 60}ms` } : undefined}>
              {/* Muchas zonas: sin contorno blanco, que con cientos de cajas tapa la hoja. */}
              {!dense && (
                <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="white" strokeOpacity={0.9} strokeWidth={stroke * 2.6} rx={stroke * 1.5} />
              )}
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                fill="none"
                stroke={c}
                strokeWidth={stroke * 1.4}
                rx={stroke * 1.5}
                pathLength={animate ? 1 : undefined}
                className={animate ? 'box-draw' : undefined}
                style={animate ? { animationDelay: `${450 + i * 60}ms` } : undefined}
              />
            </g>
          )
        })}
      {labels.map((l, i) =>
        !l ? null : (
        <g key={i} className="pin-in" style={{ animationDelay: `${i * 60 + 620}ms` }}>
          <rect x={l.x} y={l.y} width={l.w} height={l.h} rx={font * 0.28} fill={color(a.detections[i].class_id)} stroke="white" strokeWidth={stroke * 0.8} />
          <text
            x={l.x + pad}
            y={l.y + l.h / 2}
            dominantBaseline="central"
            fontSize={font}
            fontWeight={600}
            fill="white"
            style={{ fontFamily: '"Geist Variable", system-ui, sans-serif' }}
          >
            {texts[i]}
          </text>
        </g>
        ),
      )}
    </svg>
  )
}

/** Explica por qué no todas las zonas llevan etiqueta. */
export function MarksNote({ a, marks }: { a: Analysis; marks: boolean }) {
  const n = a.detections.length
  if (!marks) return <>Marcas ocultas: así se ve la hoja tal cual.</>
  if (n > DENSE) return <>{n} zonas: se dibujan solo los recuadros. El detalle está en la lista de abajo.</>
  if (n > 0) return <>Las etiquetas muestran la confianza de cada zona.</>
  return null
}

/** Título del resultado: lo primero que se lee desde el fondo del salón. */
export function VerdictTitle({ a }: { a: Analysis }) {
  const v = verdictOf(a)
  const clean = a.detections.length === 0
  const Icon = clean ? CircleCheck : TriangleAlert
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={bouncy}
      className="flex items-center gap-3 overflow-hidden rounded-xl px-4 py-3"
      style={{ background: `color-mix(in oklch, ${v.color} 11%, transparent)`, color: v.color }}
    >
      <motion.span
        className="shrink-0"
        initial={{ scale: 0, rotate: clean ? -90 : 0 }}
        animate={{ scale: 1, rotate: clean ? 0 : [0, -16, 14, -8, 0] }}
        transition={{ ...bouncy, delay: 0.15, rotate: { duration: 0.6, delay: 0.25 } }}
      >
        <Icon className="size-[2rem]" strokeWidth={2.5} aria-hidden />
      </motion.span>
      <motion.div className="min-w-0" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ ...bouncy, delay: 0.1 }}>
        <p className="text-[2rem] leading-none font-bold tracking-tight">{v.text}</p>
        <p className="mt-1 text-[0.9rem] font-medium opacity-80">
          {clean
            ? 'No se ve daño en la hoja'
            : `${zonas(a.detections.length)} con daño marcada${a.detections.length === 1 ? '' : 's'} en la foto`}
        </p>
      </motion.div>
    </motion.div>
  )
}

export function Findings({ a }: { a: Analysis }) {
  const rows = byClass(a)
  // Las barras arrancan vacías y se llenan al aparecer.
  const [filled, setFilled] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setFilled(true), 350)
    return () => clearTimeout(t)
  }, [])
  if (rows.length === 0)
    return (
      <p className="text-[1.1rem] leading-snug text-muted-foreground">
        No se ve roya, coco ni minador por encima de {pct(a.conf)} de confianza. Prueba con la otra cara de la hoja o baja la
        confianza mínima.
      </p>
    )
  return (
    <div className="space-y-4">
      {rows.map(({ cls, n, max }) => (
        <Progress
          key={cls}
          value={filled ? Math.round(max * 100) : 0}
          aria-label={`${label(cls)}: confianza ${pct(max)}`}
          className="gap-2 [&_[data-slot=progress-indicator]]:bg-(--c) [&_[data-slot=progress-indicator]]:duration-900 [&_[data-slot=progress-indicator]]:ease-out [&_[data-slot=progress-track]]:h-2.5"
          style={{ '--c': color(cls) } as CSSProperties}
        >
          <span className="flex items-center gap-2.5 text-[1.15rem] font-semibold">
            <span className="size-3 rounded-full bg-(--c)" aria-hidden />
            {label(cls)}
            <Badge variant="secondary" className="h-6 px-2.5 text-[0.85rem]">
              {zonas(n)}
            </Badge>
          </span>
          <span className="ml-auto text-[1.15rem] font-semibold tabular-nums">
            <AnimatedNumber value={max} format={pct} />
          </span>
        </Progress>
      ))}
    </div>
  )
}

export function TimingLine({ a }: { a: Analysis }) {
  const t = a.timing_ms
  // El total de la Pi incluye lo que la foto esperó en la fila: se cuenta aparte.
  const queue = t.queue ?? 0
  return (
    <p className="text-[0.95rem] text-muted-foreground">
      Tardó <span className="font-semibold text-foreground tabular-nums">{ms(t.total - queue)}</span> en la Raspberry Pi, de los
      cuales {ms(t.inference)} fueron de la red neuronal.{queue >= 500 && ` Antes esperó ${ms(queue)} su turno.`}
    </p>
  )
}

export function EmptyResult({ ready, source, touch }: { ready: boolean; source: 'usb' | 'device'; touch: boolean }) {
  const last = <>Aquí sale el resultado, con cada zona marcada en la foto.</>
  const steps =
    source === 'usb'
      ? [
          <>Pon la hoja dentro del cuadro, bien iluminada.</>,
          touch ? (
            <>
              Toca <span className="font-semibold">Analizar hoja</span>.
            </>
          ) : (
            <>
              Presiona <Kbd className="h-6 px-1.5 text-[0.85rem]">Espacio</Kbd> o <span className="font-semibold">Analizar hoja</span>.
            </>
          ),
          last,
        ]
      : [
          <>Acerca la hoja a la cámara de este {touch ? 'celular' : 'equipo'} hasta que llene el cuadro.</>,
          touch ? (
            <>
              Toca <span className="font-semibold">Analizar hoja</span>: la foto viaja a la Pi y se analiza allá.
            </>
          ) : (
            <>
              Presiona <Kbd className="h-6 px-1.5 text-[0.85rem]">Espacio</Kbd> o <span className="font-semibold">Analizar hoja</span>.
            </>
          ),
          last,
        ]
  return (
    <div className="flex h-full flex-col gap-6">
      <div className="flex items-center gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <motion.span animate={{ rotate: [0, -10, 8, 0], scale: [1, 1.1, 1.1, 1] }} transition={{ duration: 0.8, repeat: Infinity, repeatDelay: 3.5 }}>
            <ScanSearch className="size-6" aria-hidden />
          </motion.span>
        </span>
        <div>
          <p className="text-[1.6rem] leading-tight font-semibold tracking-tight">
            {ready ? 'Listo para analizar' : 'Cargando el modelo…'}
          </p>
          <p className="text-[1rem] text-muted-foreground">
            La Pi solo analiza el cuadrado central del video.
          </p>
        </div>
      </div>
      <motion.ol className="space-y-3 text-[1.05rem]" variants={stagger} initial="hidden" animate="show">
        {steps.map((s, i) => (
          <motion.li key={i} variants={slideIn} className="flex items-start gap-3">
            <Badge className="mt-0.5 size-7 shrink-0 rounded-full p-0 text-[0.9rem]">{i + 1}</Badge>
            <span className="leading-snug">{s}</span>
          </motion.li>
        ))}
      </motion.ol>
      <Separator />
      <div>
        <p className="text-[1rem] font-semibold">Qué detecta</p>
        <motion.ul className="mt-3 space-y-3" variants={stagger} initial="hidden" animate="show" transition={{ delayChildren: 0.3 }}>
          {Object.entries(CLASSES).map(([id, c]) => (
            <motion.li key={id} variants={slideIn} className="flex gap-3">
              <span className="mt-[0.45rem] size-3 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
              <p className="text-[1rem] leading-snug">
                <span className="font-semibold">{c.label}.</span> <span className="text-muted-foreground">{c.note}</span>
              </p>
            </motion.li>
          ))}
        </motion.ul>
      </div>
    </div>
  )
}
