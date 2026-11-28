import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { PwaStatus } from './components/PwaStatus'
import { EntityDetail } from './screens/EntityDetail'
import { Goals } from './screens/Goals'
import { Planner } from './screens/Planner'
import { Library } from './screens/Library'
import { Settings } from './screens/Settings'
import { Types } from './screens/Types'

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
            <Route path="/settings" element={<Settings />} />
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
        <NavLink to="/settings" className="nav-item nav-settings">
          <span className="nav-icon">⚙️</span>
          <span>Settings</span>
        </NavLink>
      </nav>
    </>
  )
}
