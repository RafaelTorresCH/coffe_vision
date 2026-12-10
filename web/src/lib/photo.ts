/**
 * Prepara una foto del celular antes de mandarla a la Pi.
 *
 * Un celular saca fotos de 12 MP o más (3-6 MB). La Pi 3B tardaría en recibirlas por Wi-Fi
 * y en decodificarlas, y el modelo igual las reduce a 640 px. Aquí se reducen en el
 * celular a 1600 px por el lado largo y se recomprimen en JPEG: pesan ~300 KB.
 * Al dibujar en un canvas la rotación EXIF queda aplicada, así que la Pi recibe la foto
 * ya derecha y las cajas coinciden con lo que se ve.
 */
const MAX_SIDE = 1600
const QUALITY = 0.9

export async function preparePhoto(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * scale)
    const h = Math.round(bmp.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('sin canvas')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', QUALITY))
    if (!blob) throw new Error('sin JPEG')
    return blob
  } catch {
    // Formato que el navegador no sabe decodificar (p. ej. HEIC fuera de Safari): se manda tal cual.
    return file
  }
}

/** true en celulares y tabletas: pantalla táctil sin mouse. */
export const isTouchDevice = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
