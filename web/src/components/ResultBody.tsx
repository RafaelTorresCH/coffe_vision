import { useState } from 'react'
import { Eye, EyeOff, LoaderCircle } from 'lucide-react'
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
    <div className="flex flex-col gap-4">
      <div className="space-y-1.5">
        <p className="flex items-center gap-2 text-[0.92rem] text-muted-foreground">
          {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          {busy ? 'Analizando una foto nueva…' : originOf(a)}
        </p>
        <VerdictTitle key={a.id} a={a} />
      </div>
      <div className={`flex flex-col gap-4 transition-opacity ${busy ? 'opacity-40' : ''}`}>
        <Photo key={a.id} a={a} photoHeight={photoHeight} />
        <Findings a={a} />
        <TimingLine a={a} />
      </div>
      {history.length > 1 && <HistoryStrip history={history} selected={a.id} onSelect={onSelect} />}
    </div>
  )
}

function Photo({ a, photoHeight }: { a: Analysis; photoHeight: string }) {
  const [marks, setMarks] = useState(true)
  return (
    <figure className="space-y-2">
      {/* Solo se fija el ancho: el alto sale de la proporción de la foto, así nunca tapa lo de abajo. */}
      <div className="relative mx-auto w-full" style={{ maxWidth: `calc(${photoHeight} * ${aspectOf(a)})` }}>
        <AnnotatedImage a={a} marks={marks} className="h-auto w-full" />
        {a.detections.length > 0 && (
          <button
            type="button"
            onClick={() => setMarks((m) => !m)}
            aria-pressed={!marks}
            className="absolute top-2.5 right-2.5 flex h-11 items-center gap-1.5 rounded-full bg-black/65 px-3.5 text-[0.85rem] font-medium text-white transition hover:bg-black/80 lg:h-9"
          >
            {marks ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            {marks ? 'Ocultar marcas' : 'Ver marcas'}
          </button>
        )}
      </div>
      <figcaption className="text-center text-[0.85rem] text-muted-foreground empty:hidden">
        <MarksNote a={a} marks={marks} />
      </figcaption>
    </figure>
  )
}

function HistoryStrip({ history, selected, onSelect }: { history: Analysis[]; selected: number; onSelect: (id: number) => void }) {
  return (
    <div className="flex gap-2 overflow-x-auto border-t pt-4">
      {history.map((h) => {
        const on = h.id === selected
        return (
          <button
            key={h.id}
            type="button"
            onClick={() => onSelect(h.id)}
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
  )
}
