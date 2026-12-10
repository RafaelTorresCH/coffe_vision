import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import Splide from '@splidejs/splide'
import PhotoSwipeLightbox from 'photoswipe/lightbox'
import '@splidejs/splide/dist/css/splide-core.min.css'
import 'photoswipe/style.css'
import './plot-gallery.css'

/** Qué muestra cada gráfica, dicho para quien no entrenó el modelo. */
const NOTES: Record<string, string> = {
  'results.png': 'Cómo bajan las pérdidas y suben las métricas a lo largo de las épocas, en entrenamiento y en validación.',
  'BoxPR_curve.png': 'Cuánta precisión se mantiene a medida que el modelo encuentra más daño. Más área bajo la curva es mejor.',
  'BoxF1_curve.png': 'El equilibrio entre precisión y exhaustividad para cada umbral. El pico marca el umbral más parejo.',
  'BoxP_curve.png': 'Qué tanto acierta lo que marca a medida que sube la confianza mínima.',
  'BoxR_curve.png': 'Cuánto del daño real encuentra a medida que sube la confianza mínima.',
  'confusion_matrix_normalized.png': 'Para cada clase real, qué porcentaje se predijo como cada clase. La diagonal son los aciertos.',
  'confusion_matrix.png': 'Lo mismo en número de cajas, con el fondo incluido: daño que no vio y falsas alarmas.',
}

interface Props {
  plots: string[]
  titles: Record<string, string>
  src?: (name: string) => string
}

type Size = { w: number; h: number }

// Fuera del componente: una función nueva en cada render rearmaría el visor.
const plotSrc = (name: string) => `/api/model/plots/${name}`
const titleOf = (titles: Record<string, string>, p: string) => titles[p] ?? p.replace(/\.png$/, '')

/**
 * Gráficas del entrenamiento: carrusel Splide en bucle, con las vecinas asomando a los lados
 * en perspectiva, arrastre con inercia, avance automático con barra de tiempo y miniaturas
 * sincronizadas. Un clic abre el visor a pantalla completa (PhotoSwipe): deslizar entre gráficas,
 * zoom con pellizco, doble toque o rueda, arrastrar para moverse y deslizar hacia abajo para cerrar.
 */
export function PlotGallery({ plots, titles, src = plotSrc }: Props) {
  const mainRef = useRef<HTMLDivElement>(null)
  const thumbsRef = useRef<HTMLDivElement>(null)
  const splideRef = useRef<Splide | null>(null)
  const lightboxRef = useRef<PhotoSwipeLightbox | null>(null)
  const sizesRef = useRef<Record<string, Size>>({})
  const [index, setIndex] = useState(0)

  const title = (p: string) => titleOf(titles, p)

  // Tamaño real de cada gráfica: el visor lo necesita para el zoom.
  useEffect(() => {
    for (const p of plots) {
      if (sizesRef.current[p]) continue
      const img = new Image()
      img.onload = () => (sizesRef.current[p] = { w: img.naturalWidth, h: img.naturalHeight })
      img.src = src(p)
    }
  }, [plots, src])

  // Carrusel principal + tira de miniaturas, sincronizados.
  useEffect(() => {
    if (!mainRef.current || !thumbsRef.current || plots.length === 0) return
    const main = new Splide(mainRef.current, {
      type: 'loop',
      focus: 'center',
      perPage: 1,
      padding: '17%', // por aquí asoman las vecinas
      gap: '1rem',
      speed: 750,
      easing: 'cubic-bezier(.22, 1, .36, 1)',
      flickPower: 400,
      updateOnMove: true, // la que llega empieza a crecer mientras se mueve
      pagination: false,
      keyboard: 'focused',
      autoplay: true,
      interval: 6000,
      pauseOnHover: true,
      pauseOnFocus: true,
      breakpoints: { 640: { padding: '9%', gap: '0.5rem', arrows: false } },
      i18n: {
        play: 'Reanudar el avance automático',
        pause: 'Pausar el avance automático',
        prev: 'Gráfica anterior',
        next: 'Gráfica siguiente',
        carousel: 'carrusel',
        slide: 'gráfica',
        slideLabel: '%s de %s',
      },
    })
    const thumbs = new Splide(thumbsRef.current, {
      isNavigation: true,
      rewind: true,
      arrows: false,
      pagination: false,
      gap: '0.6rem',
      fixedWidth: '7.5rem',
      fixedHeight: '4.75rem',
      breakpoints: { 640: { fixedWidth: '5.25rem', fixedHeight: '3.5rem', gap: '0.45rem' } },
      i18n: { slideX: 'Ver la gráfica %s', select: 'Elige la gráfica que se muestra arriba' },
    })
    main.on('move', (i: number) => setIndex(i))
    // Un clic en la del centro la abre; en una vecina, la trae al centro. Va por Splide y no
    // por onClick: en el bucle hay copias de las gráficas que React no conoce.
    main.on('click', (slide) => {
      const real = slide.slideIndex > -1 ? slide.slideIndex : slide.index
      if (real === main.index) lightboxRef.current?.loadAndOpen(real)
      else main.go(slide.index > main.index ? '>' : '<')
    })
    main.sync(thumbs)
    main.mount()
    thumbs.mount()
    splideRef.current = main
    return () => {
      main.destroy()
      thumbs.destroy()
      splideRef.current = null
    }
  }, [plots])

  // Visor a pantalla completa.
  useEffect(() => {
    const lightbox = new PhotoSwipeLightbox({
      dataSource: plots.map((p) => {
        const s = sizesRef.current[p]
        return { src: src(p), width: s?.w ?? 2400, height: s?.h ?? 1600, alt: titleOf(titles, p) }
      }),
      pswpModule: () => import('photoswipe'),
      bgOpacity: 1,
      showHideAnimationType: 'fade',
      wheelToZoom: true,
      secondaryZoomLevel: 1, // un toque o clic: tamaño real del PNG
      maxZoomLevel: 2,
      padding: { top: 56, bottom: 96, left: 8, right: 8 },
      closeTitle: 'Cerrar (Esc)',
      zoomTitle: 'Acercar o alejar',
      arrowPrevTitle: 'Anterior',
      arrowNextTitle: 'Siguiente',
      errorMsg: 'No se pudo cargar la gráfica.',
      indexIndicatorSep: ' de ',
    })
    // El tamaño real se lee en el momento de abrir, por si cargó después de montar.
    lightbox.addFilter('itemData', (data, i) => {
      const s = sizesRef.current[plots[i]]
      return s ? { ...data, width: s.w, height: s.h } : data
    })
    lightbox.on('uiRegister', () => {
      lightbox.pswp?.ui?.registerElement({
        name: 'caption',
        order: 9,
        isButton: false,
        appendTo: 'root',
        onInit: (el, pswp) => {
          const paint = () => {
            const p = plots[pswp.currIndex]
            el.innerHTML = ''
            const t = document.createElement('p')
            t.className = 'pswp-caption__title'
            t.textContent = titleOf(titles, p)
            const n = document.createElement('p')
            n.className = 'pswp-caption__note'
            n.textContent = NOTES[p] ?? ''
            el.append(t, n)
          }
          pswp.on('change', paint)
          paint()
        },
      })
    })
    // Con el visor abierto el carrusel se detiene; al cerrar queda en la gráfica que se veía.
    let playing = false
    lightbox.on('beforeOpen', () => {
      const auto = splideRef.current?.Components.Autoplay
      playing = auto ? !auto.isPaused() : false
      auto?.pause()
    })
    lightbox.on('close', () => {
      const i = lightbox.pswp?.currIndex
      if (i !== undefined) splideRef.current?.go(i)
      if (playing) splideRef.current?.Components.Autoplay.play()
    })
    lightbox.init()
    lightboxRef.current = lightbox
    return () => {
      lightbox.destroy()
      lightboxRef.current = null
    }
  }, [plots, src, titles])

  const open = (i: number) => lightboxRef.current?.loadAndOpen(i)

  if (plots.length === 0) return null
  const current = plots[Math.min(index, plots.length - 1)]

  return (
    <div className="plot-gallery">
      <div className="mb-3 flex flex-col gap-x-6 gap-y-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-h-[4.2rem] min-w-0 sm:flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.2 }}
            >
              <p className="text-[1.1rem] font-semibold">{title(current)}</p>
              <p className="mt-0.5 max-w-[70ch] text-[0.95rem] leading-snug text-muted-foreground">{NOTES[current]}</p>
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3">
          <span className="text-[0.95rem] text-muted-foreground tabular-nums">
            {index + 1} de {plots.length}
          </span>
          <button
            type="button"
            onClick={() => open(index)}
            className="inline-flex h-10 items-center gap-2 rounded-md border bg-background px-3 text-[0.95rem] font-medium transition-colors hover:bg-muted"
          >
            <Maximize2 className="size-4" aria-hidden /> Pantalla completa
          </button>
        </div>
      </div>

      <div ref={mainRef} className="splide plot-main" aria-label="Gráficas del entrenamiento">
        <div className="splide__arrows">
          <button type="button" className="splide__arrow splide__arrow--prev">
            <ChevronLeft aria-hidden />
          </button>
          <button type="button" className="splide__arrow splide__arrow--next">
            <ChevronRight aria-hidden />
          </button>
        </div>
        <div className="splide__track">
          <ul className="splide__list">
            {plots.map((p) => (
              <li key={p} className="splide__slide">
                <button
                  type="button"
                  className="plot-main__frame"
                  aria-label={`${title(p)}: ver en pantalla completa`}
                >
                  <img src={src(p)} alt={title(p)} draggable={false} />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="plot-main__time">
          <button type="button" className="splide__toggle">
            <span className="splide__toggle__play">
              <Play className="size-4" aria-hidden />
            </span>
            <span className="splide__toggle__pause">
              <Pause className="size-4" aria-hidden />
            </span>
          </button>
          <div className="splide__progress">
            <div className="splide__progress__bar" />
          </div>
        </div>
      </div>

      <div ref={thumbsRef} className="splide plot-thumbs mt-3" aria-label="Miniaturas de las gráficas">
        <div className="splide__track">
          <ul className="splide__list">
            {plots.map((p) => (
              <li key={p} className="splide__slide">
                <img src={src(p)} alt="" loading="lazy" draggable={false} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
