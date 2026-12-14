import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense } from 'react'
const App = lazy(() => import.meta.env.MODE === 'hosted' ? import('./Hosted') : import('./App'))
import './styles.css'
import './mobile.css'
import './preferences.css'

// iOS sets this only when launched from the Home Screen.
if ((navigator as Navigator & { standalone?: boolean }).standalone) {
  document.documentElement.classList.add('ios-standalone')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}><App /></Suspense>
  </StrictMode>,
)
