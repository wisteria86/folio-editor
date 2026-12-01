import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import Root from './Root'
import './styles.css'
import './slides/slides.css'

// The second-screen slide show window loads the same page with #audience.
const AudienceWindow = lazy(() => import('./slides/Show').then((m) => ({ default: m.AudienceWindow })))
const audience = location.hash === '#audience'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {audience ? <Suspense fallback={null}><AudienceWindow /></Suspense> : <Root />}
  </StrictMode>,
)
