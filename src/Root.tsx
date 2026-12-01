// Switches the window between the document editor and presentation mode.
import { lazy, Suspense, useState } from 'react'
import App from './App'
import type { OpenedFile } from './lib/platform'
import type { SlidesStart } from './slides/SlidesApp'

const SlidesApp = lazy(() => import('./slides/SlidesApp'))

type Mode = { kind: 'doc'; file?: OpenedFile | null; key: number } | { kind: 'slides'; start: SlidesStart; key: number }

export default function Root() {
  const [mode, setMode] = useState<Mode>({ kind: 'doc', key: 0 })
  if (mode.kind === 'slides') {
    return (
      <Suspense fallback={<div className="app app-loading" />}>
        <SlidesApp key={mode.key} start={mode.start} onOpenDocument={(file) => setMode({ kind: 'doc', file, key: mode.key + 1 })} />
      </Suspense>
    )
  }
  return <App key={mode.key} initialFile={mode.file} onPresentation={(start) => setMode({ kind: 'slides', start, key: mode.key + 1 })} />
}
