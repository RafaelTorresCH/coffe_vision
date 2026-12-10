import { useState } from 'react'
import { Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { motion } from 'motion/react'
import { bouncy, rise, snappy, stagger } from '@/lib/motion'
import { AnnotatedImage, aspectOf, Findings, MarksNote, originOf, TimingLine, verdictOf, VerdictTitle } from '@/components/ResultView'
import type { Analysis } from '@/lib/api'

interface Props {
  a: Analysis
  busy: boolean
  history: Analysis[]
  onSelect: (id: number) => void
  /** Alto máximo de la foto (CSS), para que quepa con lo demás. */
  photoHeight: string
}

/** Resultado completo: veredicto, foto marcada, hallazgos e historial. Sirve en el panel y en la hoja del celular. */
export function ResultBody({ a, busy, history, onSelect, photoHeight }: Props) {
  return (
    <motion.div key={a.id} className="flex flex-col gap-4" variants={stagger} initial="hidden" animate="show">
      <div className="space-y-1.5">
        <p className="flex items-center gap-2 text-[0.92rem] text-muted-foreground">
          {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          {busy ? 'Analizando una foto nueva…' : originOf(a)}
        </p>
        <VerdictTitle a={a} />
      </div>
      <div className={`flex flex-col gap-4 transition-opacity ${busy ? 'opacity-40' : ''}`}>
        <Photo a={a} photoHeight={photoHeight} />
        <motion.div variants={rise}>
          <Findings a={a} />
        </motion.div>
        <motion.div variants={rise}>
          <TimingLine a={a} />
        </motion.div>
      </div>
      {history.length > 1 && <HistoryStrip history={history} selected={a.id} onSelect={onSelect} />}
    </motion.div>
  )
}

function Photo({ a, photoHeight }: { a: Analysis; photoHeight: string }) {
  const [marks, setMarks] = useState(true)
  return (
    <figure className="space-y-2">
      {/* Solo se fija el ancho: el alto sale de la proporción de la foto, así nunca tapa lo de abajo. */}
      <div className="relative mx-auto w-full" style={{ maxWidth: `calc(${photoHeight} * ${aspectOf(a)})` }}>
        <motion.div
          initial={{ clipPath: 'inset(0% 0% 100% 0%)' }}
          animate={{ clipPath: 'inset(0% 0% 0% 0%)' }}
          transition={{ duration: 0.6, ease: 'easeInOut' }}
        >
          <AnnotatedImage a={a} marks={marks} className="h-auto w-full" />
        </motion.div>
        {/* Línea de escaneo que va revelando la foto */}
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 h-1 bg-[#7fd49a] shadow-[0_0_18px_4px_rgb(127_212_154/0.8)]"
          initial={{ top: '0%', opacity: 1 }}
          animate={{ top: '100%', opacity: [1, 1, 0] }}
          transition={{ duration: 0.6, ease: 'easeInOut', opacity: { duration: 0.75, times: [0, 0.8, 1] } }}
        />
      </div>
      {/* Debajo de la foto, nunca encima: en el celular tapaba media hoja. */}
      {a.detections.length > 0 && (
      <figcaption className="mx-auto flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[0.85rem] text-muted-foreground" style={{ maxWidth: `calc(${photoHeight} * ${aspectOf(a)})` }}>
        <span className="min-w-0 flex-1 basis-48">
          <MarksNote a={a} marks={marks} />
        </span>
        <button
          type="button"
          onClick={() => setMarks((m) => !m)}
          aria-pressed={!marks}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border bg-card px-4 font-medium text-foreground transition hover:bg-muted lg:h-9"
        >
          {marks ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          {marks ? 'Ocultar marcas' : 'Ver marcas'}
        </button>
      </figcaption>
      )}
    </figure>
  )
}

function HistoryStrip({ history, selected, onSelect }: { history: Analysis[]; selected: number; onSelect: (id: number) => void }) {
  return (
    <div className="flex gap-2 overflow-x-auto border-t pt-4">
      {history.map((h) => {
        const on = h.id === selected
        return (
          <motion.button
            key={h.id}
            layout
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: on ? 1 : 0.55, scale: 1 }}
            whileHover={{ opacity: 1, scale: 1.06 }}
            whileTap={{ scale: 0.92 }}
            transition={bouncy}
            type="button"
            onClick={() => onSelect(h.id)}
            aria-pressed={on}
            aria-label={`${verdictOf(h).text}, ${h.at.toLocaleTimeString('es-CO')}`}
            className="relative size-14 shrink-0 overflow-hidden rounded-lg"
          >
            <AnnotatedImage a={h} compact className="size-full rounded-none" />
            <span className="absolute inset-x-0 bottom-0 h-1" style={{ background: verdictOf(h).color }} />
            {/* Borde por dentro: un ring por fuera lo recorta el contenedor con scroll. */}
            <span aria-hidden className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-black/10 ring-inset" />
            {on && (
              <motion.span
                aria-hidden
                layoutId="historial"
                transition={snappy}
                className="pointer-events-none absolute inset-0 rounded-lg ring-[3px] ring-primary ring-inset"
              />
            )}
          </motion.button>
        )
      })}
    </div>
  )
}
