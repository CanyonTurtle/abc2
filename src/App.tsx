import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
          <RouteView>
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
          </RouteView>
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

/** Which tab a path belongs to, in tab-bar order. */
const tabOf = (path: string) =>
  path === '/' ? 0 : path.startsWith('/planner') ? 1 : /^\/(goals|routines)/.test(path) ? 2 : /^\/(library|entities|types)/.test(path) ? 3 : path.startsWith('/settings') ? 4 : -1

/**
 * Each new screen slides in: from the side of the tab you went to (toward the right for a tab further
 * along), pushed in from the right when going deeper within a tab and from the left coming back.
 * Only the path counts, so changing a screen's own options (?d=, a filter) doesn't animate.
 */
function RouteView({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const prev = useRef(pathname)
  const [view, setView] = useState({ path: pathname, cls: '' })
  if (view.path !== pathname) {
    const from = prev.current
    const a = tabOf(from)
    const b = tabOf(pathname)
    const depth = (p: string) => p.split('/').filter(Boolean).length
    const cls = a !== b && a >= 0 && b >= 0 ? (b > a ? 'enter-right' : 'enter-left') : depth(pathname) >= depth(from) ? 'enter-right' : 'enter-left'
    prev.current = pathname
    setView({ path: pathname, cls })
  }
  return (
    <div key={view.path} className={'route-view ' + view.cls} onAnimationEnd={(e) => e.target === e.currentTarget && setView((v) => ({ ...v, cls: '' }))}>
      {children}
    </div>
  )
}

/** Old /entities?type=… links (bookmarks, installed shortcuts) land in the Library. */
function LegacyLibrary() {
  const { search } = useLocation()
  return <Navigate to={'/library' + search} replace />
}

/**
 * The selection is one pill that springs from tab to tab: its leading edge sets off first and the
 * trailing one catches up, so it stretches on the way and overshoots a little as it lands; the bar
 * gives a small springy flex as it does.
 */
function useNavPill(path: string) {
  const nav = useRef<HTMLElement>(null)
  const [pill, setPill] = useState<{ box: { left: number; top: number; right: number; bottom: number }; dir: 1 | -1; ready: boolean } | null>(null)
  const [flex, setFlex] = useState(0)
  const last = useRef<number | null>(null)
  const measure = (animate: boolean) => {
    const n = nav.current
    const a = n?.querySelector<HTMLElement>('.nav-item.active')
    if (!n || !a) return setPill(null)
    const W = n.clientWidth
    const H = n.clientHeight
    const box = { left: a.offsetLeft, top: a.offsetTop, right: W - a.offsetLeft - a.offsetWidth, bottom: H - a.offsetTop - a.offsetHeight }
    const at = a.offsetLeft + a.offsetTop
    const dir = last.current === null || at >= last.current ? 1 : -1
    const moved = last.current !== null && at !== last.current
    last.current = at
    setPill((p) => ({ box, dir, ready: animate && !!p }))
    if (animate && moved) setFlex((f) => f + 1)
  }
  useLayoutEffect(() => measure(true), [path]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const n = nav.current
    if (!n) return
    // the layout changes (rotation, side rail ↔ tab bar, fonts loading): follow without animating
    const ro = new ResizeObserver(() => measure(false))
    ro.observe(n)
    return () => ro.disconnect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return { nav, pill, flex }
}

function Nav() {
  const location = useLocation()
  const { nav, pill, flex } = useNavPill(location.pathname)
  return (
    <>
      <nav ref={nav} className={'nav' + (flex ? (flex % 2 ? ' flex-a' : ' flex-b') : '')}>
        {pill && (
          <span
            className={'nav-pill' + (pill.ready ? ' moving' : '') + (pill.dir > 0 ? ' fwd' : ' back')}
            style={{ left: pill.box.left, top: pill.box.top, right: pill.box.right, bottom: pill.box.bottom }}
            aria-hidden
          />
        )}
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
