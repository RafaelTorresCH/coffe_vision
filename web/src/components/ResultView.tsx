import { Leaf } from 'lucide-react'
import { CLASSES, ms, pct, type Analysis } from '@/lib/api'

/** Foto analizada (solo el recorte que vio el modelo) con las cajas encima, en SVG. */
export function AnnotatedImage({ a, maxVh }: { a: Analysis; maxVh?: number }) {
  const vb = a.crop ? `${a.crop.x} ${a.crop.y} ${a.crop.size} ${a.crop.size}` : `0 0 ${a.imageWidth} ${a.imageHeight}`
  const ox = a.crop?.x ?? 0
  const oy = a.crop?.y ?? 0
  const side = a.crop?.size ?? Math.max(a.imageWidth, a.imageHeight)
  const stroke = Math.max(2, side / 260)
  const font = Math.max(14, side / 34)
  const ratio = a.crop ? 1 : a.imageWidth / a.imageHeight
  // Con maxVh la foto no pasa de ese alto: el veredicto se ve sin hacer scroll en 1366×768.
  const style = maxVh ? { aspectRatio: String(ratio), width: `min(100%, calc(${maxVh}vh * ${ratio}))` } : undefined
  return (
    <svg
      viewBox={vb}
      role="img"
      aria-label={`Foto analizada con ${a.detections.length} hallazgos`}
      className="mx-auto block h-auto w-full rounded-md bg-well"
      style={style}
    >
      <image href={a.imageUrl} x={0} y={0} width={a.imageWidth} height={a.imageHeight} />
      {a.detections.map((d, i) => {
        const [x1, y1, x2, y2] = d.box
        const c = CLASSES[d.class_id]
        const label = `${c?.label ?? d.class_name} ${pct(d.confidence)}`
        const tw = label.length * font * 0.56 + font * 0.7
        const ty = y1 + oy - font * 1.45 < oy ? y1 + oy : y1 + oy - font * 1.45
        return (
          <g key={i} className="pin-in" style={{ animationDelay: `${i * 70}ms` }}>
            <rect
              x={x1 + ox}
              y={y1 + oy}
              width={x2 - x1}
              height={y2 - y1}
              fill="none"
              stroke="white"
              strokeOpacity={0.85}
              strokeWidth={stroke * 2.2}
              rx={stroke * 2}
            />
            <rect
              x={x1 + ox}
              y={y1 + oy}
              width={x2 - x1}
              height={y2 - y1}
              fill="none"
              stroke={c?.color ?? '#fff'}
              strokeWidth={stroke}
              rx={stroke * 2}
            />
            <rect x={x1 + ox} y={ty} width={tw} height={font * 1.45} rx={font * 0.3} fill={c?.color ?? '#333'} />
            <text
              x={x1 + ox + font * 0.35}
              y={ty + font * 1.05}
              fontSize={font}
              fontWeight={650}
              fill="white"
              style={{ fontFamily: 'var(--font-sans)' }}
            >
              {label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/** Resumen por clase: cuántas zonas y la confianza más alta. */
export function Findings({ a }: { a: Analysis }) {
  const byClass = new Map<number, { n: number; max: number }>()
  for (const d of a.detections) {
    const cur = byClass.get(d.class_id) ?? { n: 0, max: 0 }
    byClass.set(d.class_id, { n: cur.n + 1, max: Math.max(cur.max, d.confidence) })
  }
  const rows = [...byClass.entries()].sort((x, y) => y[1].max - x[1].max)

  if (rows.length === 0) {
    return (
      <div className="flex gap-3 rounded-md border-l-4 border-leaf bg-[#e3ecdc] p-4">
        <Leaf className="mt-0.5 size-5 shrink-0 text-leaf" aria-hidden />
        <div>
          <p className="text-[17px] font-semibold">Sin daño visible</p>
          <p className="mt-1 text-[14px] leading-relaxed text-muted-foreground">
            El modelo no encontró roya, coco ni minador con confianza de {pct(a.conf)} o más. Prueba con otra cara de
            la hoja o baja la confianza mínima.
          </p>
        </div>
      </div>
    )
  }

  return (
    <ul className="divide-y divide-border">
      {rows.map(([cls, { n, max }]) => {
        const c = CLASSES[cls]
        return (
          <li key={cls} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
            <span className="size-3.5 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3">
                <span className="text-[17px] font-semibold">{c.label}</span>
                <span className="text-[15px] tabular-nums text-muted-foreground">
                  {n === 1 ? '1 zona' : `${n} zonas`}
                </span>
              </p>
              <div className="mt-2 flex items-center gap-3">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: `${(max * 100).toFixed(1)}%`, background: c.color }} />
                </div>
                <span className="w-14 text-right text-[14px] font-medium tabular-nums">{pct(max)}</span>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function Timing({ a }: { a: Analysis }) {
  const t = a.timing_ms
  const parts: [string, number | undefined][] = [
    ['Foto', t.capture],
    ['Decodificar', t.decode],
    ['Preparar', t.preprocess],
    ['Red neuronal', t.inference],
    ['Filtrar cajas', t.postprocess],
  ]
  return (
    <div className="text-[13px] text-muted-foreground">
      <p>
        <span className="text-[15px] font-semibold text-foreground tabular-nums">{ms(t.total)}</span> en la Raspberry
        Pi, de los cuales {ms(t.inference)} fueron de la red neuronal.
      </p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 tabular-nums">
        {parts
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt>{k}</dt>
              <dd className="text-right">{ms(v!)}</dd>
            </div>
          ))}
      </dl>
    </div>
  )
}

export function EmptyResult() {
  return (
    <div className="border-t-2 border-foreground pt-4">
      <h2 className="text-[20px] font-semibold">Todavía no hay análisis</h2>
      <p className="mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
        Pon una hoja de café dentro del cuadro y presiona <strong className="text-foreground">Analizar hoja</strong>{' '}
        (o la barra espaciadora). Aquí aparece la foto con las zonas dañadas marcadas.
      </p>
      <h3 className="mt-6 text-[14px] font-semibold">Lo que puede marcar</h3>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {Object.values(CLASSES).map((c) => (
          <li key={c.label} className="flex gap-3 py-3 text-[14px] leading-snug">
            <span className="mt-0.5 size-3.5 shrink-0 rounded-sm" style={{ background: c.color }} aria-hidden />
            <span>
              <strong className="font-semibold">{c.label}.</strong>{' '}
              <span className="text-muted-foreground">{c.note}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
