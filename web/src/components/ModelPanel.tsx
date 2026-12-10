import { useEffect, useState } from 'react'
import { CLASSES, getModel, pct, type ModelInfo } from '@/lib/api'
import { Skeleton } from '@/components/ui/skeleton'

const PLOT_TITLES: Record<string, string> = {
  'results.png': 'Pérdidas y métricas por época',
  'BoxPR_curve.png': 'Curva precisión–exhaustividad',
  'BoxF1_curve.png': 'F1 según el umbral de confianza',
  'BoxP_curve.png': 'Precisión según el umbral',
  'BoxR_curve.png': 'Exhaustividad según el umbral',
  'confusion_matrix_normalized.png': 'Matriz de confusión normalizada',
  'confusion_matrix.png': 'Matriz de confusión',
}

export function ModelPanel() {
  const [info, setInfo] = useState<ModelInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    getModel().then(setInfo).catch((e) => setError(String(e.message ?? e)))
  }, [])

  if (error) return <p className="text-destructive">No se pudo leer la información del modelo: {error}</p>
  if (!info) return <Skeleton className="h-72 w-full rounded-md" />

  const b = info.best_epoch ?? {}
  const metrics: [string, number | undefined, string][] = [
    ['mAP50–95', b['metrics/mAP50-95(B)'], 'Métrica principal: promedia qué tan bien encaja cada caja con IoU de 0.50 a 0.95.'],
    ['mAP50', b['metrics/mAP50(B)'], 'Acierta si la caja se solapa al menos 50 % con la real.'],
    ['Precisión', b['metrics/precision(B)'], 'De lo que marcó, cuánto era daño real.'],
    ['Exhaustividad', b['metrics/recall(B)'], 'Del daño real, cuánto encontró.'],
  ]

  return (
    <div className="space-y-10">
      <section className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <h2 className="text-[22px] leading-tight font-semibold">YOLO11n afinado con CoffeeLeaf‑CO v2.1.0</h2>
          <p className="mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
            Detecta y ubica daño visible en hojas de café. Partió de pesos preentrenados en COCO y se entrenó{' '}
            {info.args.epochs ?? '50'} épocas a {info.imgsz} px en GPU. En la Pi corre exportado a NCNN (
            {(info.artifact_bytes / 1e6).toFixed(1)} MB), con las mismas cajas que el modelo original.
          </p>
          <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-5">
            {metrics.map(([k, v, note]) => (
              <div key={k}>
                <dt className="text-[14px] font-medium">{k}</dt>
                <dd className="text-[30px] leading-none font-semibold tabular-nums text-leaf sm:text-[34px]">
                  {v !== undefined ? pct(v, 1) : 'n/d'}
                </dd>
                <dd className="mt-1.5 text-[13px] leading-snug text-muted-foreground">{note}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-[13px] leading-relaxed text-muted-foreground">
            Métricas de validación de la época {b.epoch ?? '?'}, no del conjunto de prueba final. La auditoría del
            dataset encontró copias transformadas entre particiones, así que no miden el desempeño en campo.
          </p>
        </div>

        <div>
          <h3 className="text-[16px] font-semibold">Qué busca</h3>
          <ul className="mt-3 space-y-4">
            {Object.entries(CLASSES).map(([id, c]) => (
              <li key={id} className="flex gap-3">
                <span className="mt-1.5 size-3.5 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
                <div>
                  <p className="text-[16px] font-semibold">{c.label}</p>
                  <p className="text-[14px] leading-relaxed text-muted-foreground">{c.note}</p>
                </div>
              </li>
            ))}
          </ul>
          <h3 className="mt-8 text-[16px] font-semibold">Entrenamiento</h3>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-[14px]">
            {(
              [
                ['Épocas', info.args.epochs],
                ['Tamaño de entrada', `${info.args.imgsz} px`],
                ['Lote', info.args.batch],
                ['Paciencia', info.args.patience],
                ['Semilla', info.args.seed],
                ['Optimizador', info.args.optimizer],
              ] as [string, string | undefined][]
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular-nums">{v ?? 'n/d'}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section>
        <h3 className="text-[16px] font-semibold">Gráficas del entrenamiento</h3>
        <div className="mt-4 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {info.plots.map((p) => (
            <figure key={p}>
              <a
                href={`/api/model/plots/${p}`}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-xl bg-white ring-1 ring-border transition-shadow hover:ring-2 hover:ring-primary"
              >
                <img src={`/api/model/plots/${p}`} alt={PLOT_TITLES[p] ?? p} loading="lazy" className="w-full" />
              </a>
              <figcaption className="mt-2 text-[13px] text-muted-foreground">{PLOT_TITLES[p] ?? p}</figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  )
}
