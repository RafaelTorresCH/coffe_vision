import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { motion } from 'motion/react'
import { AnimatedNumber, MotionCard } from '@/components/Motion'
import { rise, slideIn, soft, stagger } from '@/lib/motion'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { PlotGallery } from '@/components/PlotGallery'
import { CLASSES, getModel, pct, type ModelInfo } from '@/lib/api'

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

  if (error)
    return (
      <div className="mx-auto max-w-[90rem] p-5">
        <Alert variant="destructive">
          <Info />
          <AlertTitle className="text-[1rem]">No se pudo leer la información del modelo</AlertTitle>
          <AlertDescription className="text-[0.95rem]">{error}</AlertDescription>
        </Alert>
      </div>
    )
  if (!info)
    return (
      <div className="mx-auto grid max-w-[90rem] gap-5 p-5 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-36 rounded-xl" />
        ))}
      </div>
    )

  const b = info.best_epoch ?? {}
  const metrics: [string, number | undefined, string][] = [
    ['mAP50–95', b['metrics/mAP50-95(B)'], 'Qué tan bien encaja cada caja, exigiendo de 50 a 95 % de solape.'],
    ['mAP50', b['metrics/mAP50(B)'], 'Acierto si la caja se solapa al menos 50 % con la real.'],
    ['Precisión', b['metrics/precision(B)'], 'De lo que marcó, cuánto era daño real.'],
    ['Exhaustividad', b['metrics/recall(B)'], 'Del daño real, cuánto encontró.'],
  ]

  return (
    <div className="mx-auto max-w-[90rem] space-y-5 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[1.75rem] font-bold tracking-tight">YOLO11n afinado con CoffeeLeaf‑CO v2.1.0</h2>
          <p className="mt-1 max-w-[70ch] text-[1.05rem] text-muted-foreground">
            Partió de pesos preentrenados en COCO y se entrenó {info.args.epochs ?? '50'} épocas a {info.imgsz} px en GPU. En la Pi
            corre exportado a NCNN ({(info.artifact_bytes / 1e6).toFixed(1)} MB) y da las mismas cajas que el modelo original.
          </p>
        </div>
        <Badge variant="secondary" className="h-8 px-3 text-[0.9rem]">
          Validación, época {b.epoch ?? '?'}
        </Badge>
      </div>

      <motion.div className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4" variants={stagger} initial="hidden" animate="show">
        {metrics.map(([k, v, note], i) => (
          <MotionCard key={k} variants={rise} whileHover={{ y: -5 }} className="gap-2 py-4 sm:py-5">
            <CardHeader className="px-4 sm:px-5">
              <CardDescription className="text-[1rem] font-medium text-foreground">{k}</CardDescription>
              <CardTitle className={`text-[1.9rem] font-bold whitespace-nowrap tabular-nums sm:text-[2.6rem] ${i === 0 ? 'text-primary' : ''}`}>
                {v !== undefined ? <AnimatedNumber value={v} format={(n) => pct(n, 1)} /> : 'n/d'}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 text-[0.9rem] leading-snug text-muted-foreground sm:px-5 sm:text-[0.95rem]">{note}</CardContent>
          </MotionCard>
        ))}
      </motion.div>

      <Alert>
        <Info />
        <AlertTitle className="text-[1rem]">Son métricas de validación, no del conjunto de prueba</AlertTitle>
        <AlertDescription className="text-[0.95rem]">
          La auditoría del dataset encontró copias transformadas entre particiones, así que no miden el desempeño en campo.
        </AlertDescription>
      </Alert>

      <motion.div
        className="grid gap-5 lg:grid-cols-[1.4fr_1fr]"
        variants={stagger}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.15 }}
      >
        <MotionCard variants={rise} className="py-5">
          <CardHeader className="px-5">
            <CardTitle className="text-[1.2rem]">Qué detecta</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 px-5">
            {Object.entries(CLASSES).map(([id, c]) => (
              <motion.div key={id} variants={slideIn} className="flex gap-3">
                <span className="mt-[0.45rem] size-3 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
                <p className="text-[1.05rem] leading-snug">
                  <span className="font-semibold">{c.label}.</span> <span className="text-muted-foreground">{c.note}</span>
                </p>
              </motion.div>
            ))}
          </CardContent>
        </MotionCard>
        <MotionCard variants={rise} className="py-5">
          <CardHeader className="px-5">
            <CardTitle className="text-[1.2rem]">Entrenamiento</CardTitle>
          </CardHeader>
          <CardContent className="px-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-[1.05rem]">
              {(
                [
                  ['Épocas', info.args.epochs],
                  ['Tamaño de entrada', info.args.imgsz && `${info.args.imgsz} px`],
                  ['Lote', info.args.batch],
                  ['Paciencia', info.args.patience],
                  ['Semilla', info.args.seed],
                  ['Optimizador', info.args.optimizer],
                ] as [string, string | undefined][]
              ).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="text-right font-medium tabular-nums">{v ?? 'n/d'}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </MotionCard>
      </motion.div>

      <motion.div initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true, amount: 0.1 }} transition={soft}>
        <h3 className="text-[1.2rem] font-semibold">Gráficas del entrenamiento</h3>
        <p className="text-[0.95rem] text-muted-foreground">Haz clic en una para verla en pantalla completa y hacer zoom.</p>
        <div className="mt-4">
          <PlotGallery plots={info.plots} titles={PLOT_TITLES} />
        </div>
      </motion.div>
    </div>
  )
}
