import { TriangleAlert, Zap } from 'lucide-react'
import type { Status } from '@/lib/api'

function Reading({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'warn' | 'bad' }) {
  const color = tone === 'bad' ? 'text-destructive' : tone === 'warn' ? 'text-[#9a5a00]' : 'text-foreground'
  return (
    <div className="py-3">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 text-[26px] leading-tight font-semibold tabular-nums ${color}`}>{value}</dd>
      {hint && <dd className="mt-0.5 text-[13px] text-muted-foreground">{hint}</dd>}
    </div>
  )
}

export function PiPanel({ status }: { status: Status | null }) {
  if (!status) return <p className="text-muted-foreground">Conectando con la Raspberry Pi…</p>
  const s = status.system
  const temp = s.temp_c ?? 0
  const throttled = s.cpu_mhz !== null && s.cpu_max_mhz !== null && s.cpu_mhz < s.cpu_max_mhz * 0.6 && s.load_1m > 1
  const memUsed = s.mem_total_mib && s.mem_available_mib ? s.mem_total_mib - s.mem_available_mib : null

  return (
    <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
      <section>
        <h2 className="text-[18px] font-semibold">{s.board ?? 'Raspberry Pi'}</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">
          Todo corre aquí: la cámara, la red neuronal y esta página. No hay nube.
        </p>

        {(s.undervoltage_now || s.undervoltage_seen) && (
          <div className="mt-5 flex gap-3 rounded-md border-l-4 border-[#c27a1a] bg-[#fbf0e1] p-4" role="alert">
            <Zap className="mt-0.5 size-5 shrink-0 text-[#9a5a00]" aria-hidden />
            <div className="text-[14px] leading-relaxed">
              <p className="font-semibold text-[#6b3f00]">
                {s.undervoltage_now ? 'Subvoltaje en este momento' : 'Hubo subvoltaje desde que arrancó el servicio'}
              </p>
              <p className="mt-1 text-[#6b3f00]">
                La fuente no entrega suficiente corriente y la Pi se frena (o se reinicia). Usa una fuente de 5.1 V y
                2.5 A con cable corto y grueso.
                {s.undervoltage_seconds > 0 && ` Acumulado: ${s.undervoltage_seconds} s.`}
              </p>
            </div>
          </div>
        )}

        <dl className="mt-4 grid grid-cols-2 gap-x-8 divide-y divide-border sm:grid-cols-3 sm:divide-y-0">
          <Reading
            label="Temperatura"
            value={s.temp_c !== null ? `${temp.toFixed(1)} °C` : 'n/d'}
            hint={s.max_temp_c !== null ? `máxima ${s.max_temp_c.toFixed(1)} °C` : undefined}
            tone={temp >= 80 ? 'bad' : temp >= 70 ? 'warn' : undefined}
          />
          <Reading
            label="CPU"
            value={s.cpu_mhz !== null ? `${s.cpu_mhz} MHz` : 'n/d'}
            hint={throttled ? 'frenada' : `de ${s.cpu_max_mhz ?? '?'} MHz`}
            tone={throttled ? 'warn' : undefined}
          />
          <Reading label="Carga (1 min)" value={s.load_1m.toFixed(2)} hint="4 núcleos" />
          <Reading
            label="RAM en uso"
            value={memUsed !== null ? `${memUsed} MiB` : 'n/d'}
            hint={s.mem_total_mib ? `de ${s.mem_total_mib} MiB` : undefined}
            tone={s.mem_available_mib !== null && s.mem_available_mib < 120 ? 'warn' : undefined}
          />
          <Reading label="Análisis hechos" value={String(status.analyses)} hint={`servicio activo ${fmtUptime(status.uptime_s)}`} />
          <Reading
            label="Cámara"
            value={status.camera.online ? `${status.camera.width}×${status.camera.height}` : 'sin señal'}
            hint={
              status.camera.online
                ? `${status.camera.captured_fps ?? '?'} fps, ${status.camera.clients ?? 0} viendo`
                : 'revisa el cable USB'
            }
            tone={status.camera.online ? undefined : 'bad'}
          />
        </dl>
      </section>

      <section className="border-t-2 border-foreground pt-4">
        <h2 className="text-[18px] font-semibold">Por qué así</h2>
        <ul className="mt-3 space-y-3 text-[14px] leading-relaxed">
          <li>
            <strong>Video sin tocar.</strong> La webcam ya comprime en MJPEG; ustreamer reenvía esos cuadros tal cual
            y la Pi casi no gasta CPU en el video.
          </li>
          <li>
            <strong>Red neuronal sin PyTorch.</strong> El modelo corre en NCNN con {status.backend ?? '2 hilos'}: 1.07 s
            por foto y 180 MiB, contra 1.33 s y 429 MiB con PyTorch, medido en esta misma Pi.
          </li>
          <li>
            <strong>Un análisis a la vez.</strong> Solo se analiza al presionar el botón; nunca en continuo.
          </li>
        </ul>
        {temp >= 75 && (
          <p className="mt-4 flex gap-2 text-[13px] text-[#9a5a00]">
            <TriangleAlert className="size-4 shrink-0" aria-hidden /> Está caliente: un disipador o ventilador evita que se
            frene.
          </p>
        )}
      </section>
    </div>
  )
}

function fmtUptime(s: number) {
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
}
