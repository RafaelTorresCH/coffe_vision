export type ClassId = 0 | 1 | 2

export interface Detection {
  class_id: ClassId
  class_name: string
  confidence: number
  box: [number, number, number, number]
}

export interface AnalysisResult {
  width: number
  height: number
  detections: Detection[]
  timing_ms: Record<string, number>
  crop: { x: number; y: number; size: number } | null
  source: 'camera' | 'upload'
  conf: number
  iou: number
  image?: string
}

/** Resultado listo para mostrar: incluye la URL de la imagen y su geometría completa. */
export interface Analysis extends AnalysisResult {
  id: number
  at: Date
  imageUrl: string
  imageWidth: number
  imageHeight: number
  fileName?: string
}

export interface PiHealth {
  board: string | null
  temp_c: number | null
  max_temp_c: number | null
  cpu_mhz: number | null
  cpu_max_mhz: number | null
  load_1m: number
  mem_total_mib: number | null
  mem_available_mib: number | null
  undervoltage_now: boolean | null
  undervoltage_seen: boolean
  undervoltage_seconds: number
  last_undervoltage_ago_s: number | null
}

export interface Status {
  model_ready: boolean
  busy: boolean
  /** Fotos en la fila, sin contar la que se está analizando. */
  waiting?: number
  backend: string | null
  warmup_ms: number | null
  uptime_s: number
  analyses: number
  camera: {
    online: boolean
    width?: number
    height?: number
    captured_fps?: number
    clients?: number
    error?: string
  }
  stream_port: number
  stream_path?: string
  /** Puerto HTTPS de la Pi (cámara del dispositivo); null si no hay certificado. */
  https_port?: number | null
  system: PiHealth
}

export type EpochRow = Record<string, number>

export interface ModelInfo {
  name: string
  arch: string
  task: string
  imgsz: number
  names: Record<string, string>
  source_sha256: string
  exported_with: string
  artifact_bytes: number
  args: Record<string, string>
  best_epoch: EpochRow | null
  final_epoch: EpochRow | null
  history: EpochRow[]
  plots: string[]
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(body.error ?? `Error ${res.status}`, res.status)
  return body as T
}

export const getStatus = () => fetch('/api/status', { cache: 'no-store' }).then((r) => json<Status>(r))
export const getModel = () => fetch('/api/model').then((r) => json<ModelInfo>(r))

export const analyzeCamera = (conf: number) =>
  fetch(`/api/analyze/capture?crop=1&conf=${conf}`, { method: 'POST' }).then((r) => json<AnalysisResult>(r))

export const analyzeUpload = (file: Blob, conf: number) =>
  fetch(`/api/analyze/upload?conf=${conf}`, {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
  }).then((r) => json<AnalysisResult>(r))

// El video sale por el mismo origen (/api/stream): ningún bloqueador ni proxy lo corta.
export const streamUrl = (s: Pick<Status, 'stream_path'>) => s.stream_path ?? '/api/stream'

/** Nombres y descripciones para el público; colores en CSS (--roya, --coco, --minador). */
export const CLASSES: Record<number, { label: string; color: string; note: string }> = {
  0: {
    label: 'Roya',
    color: 'var(--roya)',
    note: 'Pústulas anaranjadas y polvosas de Hemileia vastatrix, sobre todo en el envés.',
  },
  1: {
    label: 'Coco',
    color: 'var(--coco)',
    note: 'Daño visible atribuido a picudos (perforaciones y mordeduras). No confirma qué insecto fue.',
  },
  2: {
    label: 'Minador',
    color: 'var(--minador)',
    note: 'Manchas necróticas color café donde la larva del minador se come el tejido por dentro.',
  },
}

/** "87 %" con espacio no separable, para leer. No sirve como valor CSS: usa cssPct. */
export const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)} %`
export const cssPct = (v: number) => `${Math.max(0, Math.min(1, v)) * 100}%`
export const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`)
