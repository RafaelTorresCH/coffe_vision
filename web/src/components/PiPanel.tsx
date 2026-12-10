import { Cpu, Gauge, MemoryStick, Presentation, ScanLine, Thermometer, TriangleAlert, Video, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { AnimatedNumber, MotionCard } from '@/components/Motion'
import { rise, stagger } from '@/lib/motion'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { Status } from '@/lib/api'

type Tone = 'warn' | 'bad' | undefined

function Reading({ icon: Icon, label, value, hint, tone }: { icon: LucideIcon; label: string; value: ReactNode; hint?: string; tone?: Tone }) {
  const color = tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : ''
  return (
    <MotionCard variants={rise} whileHover={{ y: -5 }} className="gap-1 py-4 sm:py-5">
      <CardHeader className="px-4 sm:px-5">
        <CardDescription className="text-[1rem]">{label}</CardDescription>
        <CardAction>
          <motion.span
            className="block"
            animate={tone ? { scale: [1, 1.25, 1] } : { scale: 1 }}
            transition={tone ? { duration: 1.1, repeat: Infinity } : undefined}
          >
            <Icon className={`size-5 ${tone ? color : 'text-muted-foreground'}`} aria-hidden />
          </motion.span>
        </CardAction>
        <CardTitle className={`text-[1.6rem] font-bold whitespace-nowrap tabular-nums transition-colors sm:text-[2.2rem] ${color}`}>{value}</CardTitle>
      </CardHeader>
      {hint && <CardContent className="px-4 text-[0.9rem] text-muted-foreground sm:px-5 sm:text-[0.95rem]">{hint}</CardContent>}
    </MotionCard>
  )
}

export function PiPanel({ status }: { status: Status | null }) {
  if (!status) return <p className="mx-auto max-w-[90rem] p-5 text-[1.05rem] text-muted-foreground">Conectando con la Raspberry Pi…</p>
  const s = status.system
  const temp = s.temp_c ?? 0
  const throttled = s.cpu_mhz !== null && s.cpu_max_mhz !== null && s.cpu_mhz < s.cpu_max_mhz * 0.6 && s.load_1m > 1
  const memUsed = s.mem_total_mib && s.mem_available_mib ? s.mem_total_mib - s.mem_available_mib : null

  return (
    <div className="mx-auto max-w-[90rem] space-y-5 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[1.75rem] font-bold tracking-tight">{s.board ?? 'Raspberry Pi'}</h2>
          <p className="mt-1 text-[1.05rem] text-muted-foreground">Todo corre aquí: la cámara, la red neuronal y esta página. No hay nube.</p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="secondary" className="h-8 px-3 text-[0.9rem]">
            {status.backend ?? 'NCNN'}
          </Badge>
          <a
            href="/?proyector=1"
            target="_blank"
            rel="noreferrer"
            className="flex h-10 items-center gap-2 rounded-xl border bg-card px-4 text-[0.95rem] font-medium transition-colors hover:bg-accent max-lg:hidden"
          >
            <Presentation className="size-5" aria-hidden /> Pantalla para el proyector
          </a>
        </div>
      </div>

      {(s.undervoltage_now || s.undervoltage_seen) && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900">
          <Zap />
          <AlertTitle className="line-clamp-none text-[1.05rem]">
            {s.undervoltage_now ? 'Subvoltaje en este momento' : 'Hubo subvoltaje desde que arrancó el servicio'}
          </AlertTitle>
          <AlertDescription className="text-[0.95rem] text-amber-800">
            La fuente no entrega suficiente corriente y la Pi se frena o se reinicia. Usa una fuente de 5.1 V y 2.5 A con cable corto y
            grueso.{s.undervoltage_seconds > 0 && ` Acumulado: ${s.undervoltage_seconds} s.`}
          </AlertDescription>
        </Alert>
      )}

      <motion.div className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-3" variants={stagger} initial="hidden" animate="show">
        <Reading
          icon={Thermometer}
          label="Temperatura"
          value={s.temp_c !== null ? <AnimatedNumber value={temp} format={(v) => `${v.toFixed(1)} °C`} /> : 'n/d'}
          hint={s.max_temp_c !== null ? `Máxima ${s.max_temp_c.toFixed(1)} °C` : undefined}
          tone={temp >= 80 ? 'bad' : temp >= 70 ? 'warn' : undefined}
        />
        <Reading
          icon={Cpu}
          label="CPU"
          value={s.cpu_mhz !== null ? <AnimatedNumber value={s.cpu_mhz} format={(v) => `${Math.round(v)} MHz`} /> : 'n/d'}
          hint={throttled ? 'Frenada por temperatura o energía' : `De ${s.cpu_max_mhz ?? '?'} MHz`}
          tone={throttled ? 'warn' : undefined}
        />
        <Reading icon={Gauge} label="Carga (1 min)" value={<AnimatedNumber value={s.load_1m} format={(v) => v.toFixed(2)} />} hint="Sobre 4 núcleos" />
        <Reading
          icon={MemoryStick}
          label="RAM en uso"
          value={memUsed !== null ? <AnimatedNumber value={memUsed} format={(v) => `${Math.round(v)} MiB`} /> : 'n/d'}
          hint={s.mem_total_mib ? `De ${s.mem_total_mib} MiB` : undefined}
          tone={s.mem_available_mib !== null && s.mem_available_mib < 120 ? 'warn' : undefined}
        />
        <Reading icon={ScanLine} label="Análisis hechos" value={<AnimatedNumber value={status.analyses} format={(v) => String(Math.round(v))} />} hint={`Servicio activo hace ${fmtUptime(status.uptime_s)}`} />
        <Reading
          icon={Video}
          label="Cámara"
          value={status.camera.online ? `${status.camera.width}×${status.camera.height}` : 'Sin señal'}
          hint={status.camera.online ? `${status.camera.captured_fps ?? '?'} fps, ${status.camera.clients ?? 0} viendo` : 'Revisa el cable USB'}
          tone={status.camera.online ? undefined : 'bad'}
        />
      </motion.div>

      <Card className="py-5">
        <CardHeader className="px-5">
          <CardTitle className="text-[1.2rem]">Por qué así</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 px-5 text-[1.02rem] leading-relaxed md:grid-cols-3">
          <p>
            <span className="font-semibold">Video sin tocar.</span>{' '}
            <span className="text-muted-foreground">
              La webcam ya comprime en MJPEG; ustreamer reenvía esos cuadros tal cual y la Pi casi no gasta CPU en el video.
            </span>
          </p>
          <p>
            <span className="font-semibold">Red neuronal sin PyTorch.</span>{' '}
            <span className="text-muted-foreground">
              NCNN con {status.backend ?? '2 hilos'}: 1.07 s por foto y 180 MiB, contra 1.33 s y 429 MiB con PyTorch, medido en esta misma
              Pi.
            </span>
          </p>
          <p>
            <span className="font-semibold">Un análisis a la vez.</span>{' '}
            <span className="text-muted-foreground">Solo se analiza al presionar el botón, nunca en continuo.</span>
          </p>
        </CardContent>
      </Card>

      {temp >= 75 && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900">
          <TriangleAlert />
          <AlertTitle className="text-[1.05rem]">Está caliente</AlertTitle>
          <AlertDescription className="text-[0.95rem] text-amber-800">Un disipador o ventilador evita que se frene.</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

function fmtUptime(s: number) {
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
}
