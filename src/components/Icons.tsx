import type { ReactNode, SVGProps } from 'react'

/**
 * Casebook's own icons, for the app's chrome (records keep the emoji you give them). One grid:
 * 24px, 1.75px rounded strokes in currentColor. Each has a "duo" part (class `i-duo`) that fills
 * softly when its tab or button is active, so a selected icon reads as filled, not just recoloured.
 * Each borrows something from the app itself: the planner page has the timeline's now line, the
 * goal is the tiles' progress ring, the library is a case file.
 */
function Svg({ children, size = 24, ...rest }: { children: ReactNode; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="icon"
      {...rest}
    >
      {children}
    </svg>
  )
}

type P = { size?: number }

/** A planner page on its two rings, with the now line across it. */
export const PlannerIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect className="i-duo" x="4" y="5" width="16" height="15.5" rx="3" />
    <path d="M8.5 3v4M15.5 3v4" />
    <path className="i-now" d="M4 13.5h16" />
    <circle className="i-now-dot" cx="7.5" cy="13.5" r="1.4" fill="currentColor" stroke="none" />
  </Svg>
)

/** A progress ring most of the way round, the way goal tiles show it. */
export const GoalsIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle className="i-duo" cx="12" cy="12" r="8.25" stroke="none" />
    <circle cx="12" cy="12" r="8.25" strokeWidth={1.25} opacity={0.35} />
    <path d="M12 3.75A8.25 8.25 0 1 1 3.75 12" strokeWidth={2.4} />
    <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
  </Svg>
)

/** A case file: a folder with its tab, an index card peeking out. */
export const LibraryIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M7 7.5V4.75A1.25 1.25 0 0 1 8.25 3.5h7.5A1.25 1.25 0 0 1 17 4.75V7.5" />
    <path className="i-duo" d="M3.5 9a1.5 1.5 0 0 1 1.5-1.5h4l1.5 1.75H19a1.5 1.5 0 0 1 1.5 1.5v7.75A2 2 0 0 1 18.5 20.5h-13a2 2 0 0 1-2-2Z" />
    <path d="M8 14.5h5" />
  </Svg>
)

/** Three sliders: tune it to you. */
export const SettingsIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 7h16M4 12h16M4 17h16" strokeWidth={1.5} />
    <circle className="i-duo" cx="9" cy="7" r="2.25" fill="var(--surface, #fff)" />
    <circle className="i-duo" cx="15.5" cy="12" r="2.25" fill="var(--surface, #fff)" />
    <circle className="i-duo" cx="7" cy="17" r="2.25" fill="var(--surface, #fff)" />
  </Svg>
)

/** A small calendar leaf, for date buttons. */
export const CalendarIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <rect className="i-duo" x="4" y="5" width="16" height="15.5" rx="3" />
    <path d="M8.5 3v4M15.5 3v4M4 10h16" />
  </Svg>
)

/** A loop that comes back round: something done on a rhythm. */
export const RoutineIcon = ({ size = 18 }: P) => (
  <Svg size={size}>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M19.5 4.5v3.5H16" />
    <path d="M12 8.5V12l2.5 1.75" />
  </Svg>
)

/** The sun: what's on today. */
export const TodayIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle className="i-duo" cx="12" cy="12" r="4.25" />
    <path d="M12 2.75v2M12 19.25v2M2.75 12h2M19.25 12h2M5.45 5.45l1.4 1.4M17.15 17.15l1.4 1.4M5.45 18.55l1.4-1.4M17.15 6.85l1.4-1.4" />
  </Svg>
)
