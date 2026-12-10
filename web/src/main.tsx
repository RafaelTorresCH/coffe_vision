import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig, preloadFeatures } from 'motion/react'
import './index.css'
import App from './App.tsx'

// Desde ya: así la primera pestaña que se toque también se desliza.
preloadFeatures()

// ?proyector=1: la pantalla para el video beam. Aparte, para que los celulares no la descarguen.
const Projector = lazy(() => import('./components/Projector.tsx'))
const projector = new URLSearchParams(location.search).has('proyector')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      {projector ? (
        <Suspense fallback={null}>
          <Projector />
        </Suspense>
      ) : (
        <App />
      )}
    </MotionConfig>
  </StrictMode>,
)
