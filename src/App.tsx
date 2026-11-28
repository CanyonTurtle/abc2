import { useRef, useState } from 'react'
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { PwaStatus } from './components/PwaStatus'
import { Modal } from './components/ui'
import { EntityDetail } from './screens/EntityDetail'
import { Goals } from './screens/Goals'
import { Planner } from './screens/Planner'
import { Library } from './screens/Library'
import { Types } from './screens/Types'
import { exportData, useStore, type Data } from './store'

export default function App() {
  return (
    <HashRouter>
      <div className="app">
        <Nav />
        <main className="main">
          <Routes>
            <Route path="/" element={<Planner />} />
            <Route path="/goals" element={<Goals />} />
            <Route path="/library" element={<Library />} />
            <Route path="/entities" element={<LegacyLibrary />} />
            <Route path="/entities/:id" element={<EntityDetail />} />
            <Route path="/types" element={<Types />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <PwaStatus />
      </div>
    </HashRouter>
  )
}

/** Old /entities?type=… links (bookmarks, installed shortcuts) land in the Library. */
function LegacyLibrary() {
  const { search } = useLocation()
  return <Navigate to={'/library' + search} replace />
}

function Nav() {
  const [settings, setSettings] = useState(false)
  const location = useLocation()
  return (
    <>
      <nav className="nav">
        <div className="brand">
          <span className="brand-mark">◆</span> Casebook
        </div>
        <NavLink to="/" end className="nav-item">
          <span className="nav-icon">🗓</span>
          <span>Planner</span>
        </NavLink>
        <NavLink to="/goals" className="nav-item">
          <span className="nav-icon">🎯</span>
          <span>Goals</span>
        </NavLink>
        <NavLink
          to="/library"
          className={({ isActive }) => 'nav-item' + (isActive || location.pathname.startsWith('/entities') ? ' active' : '')}
        >
          <span className="nav-icon">🗂️</span>
          <span>Library</span>
        </NavLink>
        <button className="nav-item nav-settings" onClick={() => setSettings(true)}>
          <span className="nav-icon">⚙️</span>
          <span>Data</span>
        </button>
      </nav>
      {settings && <DataModal onClose={() => setSettings(false)} />}
    </>
  )
}

function DataModal({ onClose }: { onClose: () => void }) {
  const importData = useStore((s) => s.importData)
  const resetDemo = useStore((s) => s.resetDemo)
  const clearAll = useStore((s) => s.clearAll)
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')

  const download = () => {
    const blob = new Blob([JSON.stringify(exportData(), null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `casebook-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <Modal title="Your data" onClose={onClose}>
      <p className="muted">
        Everything is stored locally in this browser. Export a backup regularly, or to move to another device.
      </p>
      <div className="stack">
        <button className="btn" onClick={download}>
          ⬇ Export backup (JSON)
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          ⬆ Import backup…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              const d = JSON.parse(await f.text()) as Data
              if (!Array.isArray(d.entities) || !Array.isArray(d.types)) throw new Error('bad file')
              if (confirm('Replace all current data with this backup?')) {
                importData(d)
                setMsg('Imported ✓')
              }
            } catch {
              setMsg('That file is not a Casebook backup.')
            }
            e.target.value = ''
          }}
        />
        <button className="btn ghost" onClick={() => confirm('Replace everything with demo data?') && resetDemo()}>
          Load demo data
        </button>
        <button
          className="btn danger ghost"
          onClick={() => confirm('Erase ALL data? This cannot be undone.') && clearAll()}
        >
          Start fresh (erase everything)
        </button>
        {msg && <div className="small">{msg}</div>}
      </div>
    </Modal>
  )
}
