import { useState } from 'react'
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { PwaStatus } from './components/PwaStatus'
import { SyncFab } from './components/SyncFab'
import { SyncDebrief } from './components/SyncDebrief'
import { ReachPrompt } from './components/ReachPrompt'
import { GoalsIcon, LibraryIcon, PlannerIcon, SettingsIcon, TodayIcon } from './components/Icons'
import { Modal } from './components/ui'
import { isIOS } from './lib/calendarSync'
import { isStandalone, type DeepLink } from './lib/deeplink'
import { EntityDetail } from './screens/EntityDetail'
import { Goals } from './screens/Goals'
import { Planner } from './screens/Planner'
import { Today } from './screens/Today'
import { Library } from './screens/Library'
import { Settings } from './screens/Settings'
import { Types } from './screens/Types'
import { Routines } from './screens/Routines'
import { Session } from './screens/Session'

export default function App({ openedFromLink = null }: { openedFromLink?: DeepLink | null }) {
  return (
    <HashRouter>
      <div className="app">
        <Nav />
        <main className="main">
          <Routes>
            <Route path="/" element={<Today />} />
            <Route path="/planner" element={<Planner />} />
            <Route path="/goals" element={<Goals />} />
            <Route path="/library" element={<Library />} />
            <Route path="/entities" element={<LegacyLibrary />} />
            <Route path="/entities/:id" element={<EntityDetail />} />
            <Route path="/types" element={<Types />} />
            <Route path="/routines" element={<Routines />} />
            <Route path="/routines/:id" element={<Session />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/:section" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <PwaStatus />
        <SyncDebrief />
        <ReachPrompt />
        <SyncFab />
      </div>
      {/* last, so it stacks above anything the link opened */}
      {openedFromLink && isIOS() && !isStandalone() && <SafariNotice link={openedFromLink} />}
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
          <span className="nav-icon"><TodayIcon /></span>
          <span>Today</span>
        </NavLink>
        <NavLink to="/planner" className="nav-item">
          <span className="nav-icon"><PlannerIcon /></span>
          <span>Planner</span>
        </NavLink>
        <NavLink
          to="/goals"
          className={({ isActive }) => 'nav-item' + (isActive || location.pathname.startsWith('/routines') ? ' active' : '')}
        >
          <span className="nav-icon"><GoalsIcon /></span>
          <span>Goals</span>
        </NavLink>
        <NavLink
          to="/library"
          className={({ isActive }) => 'nav-item' + (isActive || location.pathname.startsWith('/entities') ? ' active' : '')}
        >
          <span className="nav-icon"><LibraryIcon /></span>
          <span>Library</span>
        </NavLink>
        <NavLink to="/settings" className="nav-item nav-settings">
          <span className="nav-icon"><SettingsIcon /></span>
          <span>Settings</span>
        </NavLink>
      </nav>
    </>
  )
}

/**
 * iPhone/iPad: links from other apps (e.g. Google Calendar) always open in Safari, and Safari keeps
 * separate storage from the Home Screen app, so the user's data isn't here. Say so plainly.
 */
function SafariNotice({ link }: { link: DeepLink }) {
  const [open, setOpen] = useState(true)
  if (!open) return null
  return (
    <Modal title="Open Casebook from your Home Screen" onClose={() => setOpen(false)}>
      {link.title && <p className="safari-notice-title">{link.title}</p>}
      <p>
        This link opened in Safari. On iPhone, links from other apps can't open Home Screen apps, and Safari can't see the
        data saved in your Casebook app.
      </p>
      <p className="muted small">
        Switch to <strong>Casebook</strong> on your Home Screen to see this {link.route.startsWith('/entities') ? 'task' : 'event'}. Reminders and details also
        appear right in Google Calendar.
      </p>
      <div className="row">
        <span className="spacer" />
        <button className="btn ghost" onClick={() => setOpen(false)}>
          Continue in Safari
        </button>
      </div>
    </Modal>
  )
}
