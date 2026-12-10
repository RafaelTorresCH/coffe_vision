/*
 * Demo con público: la gente escanea el QR del proyector y entra con ?demo=1.
 * El invitado solo usa la cámara de su celular; la webcam de la Pi queda para quien presenta.
 */

/** Entró por el QR de la demo. */
export const isGuest = () => new URLSearchParams(location.search).has('demo')

const KEY = 'cv-bienvenida'
/** Marca en la dirección para no repetir la bienvenida al pasar de http a https. */
export const CAMERA_HASH = '#camara'

/** Ya aceptó en esta visita. Con sessionStorage bloqueado (modo privado) vuelve a preguntar. */
export function hasAccepted() {
  if (location.hash === CAMERA_HASH) return true
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function rememberAccepted() {
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    /* sin almacenamiento: solo vale para esta carga */
  }
}

/** El navegador presta la cámara en vivo: exige https (o localhost). */
export const canStreamCamera = () => window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia)
