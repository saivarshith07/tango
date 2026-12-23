import { MOON, type Mark } from '@tango/shared/types'

/** The site is served from a folder online, so its files are found from the page, not from "/". */
export const ICON_URL = `${import.meta.env.BASE_URL}icon.svg`

export function MarkIcon({ mark, className = 'mark' }: { mark: Mark; className?: string }) {
  return mark === MOON ? (
    <svg className={className} viewBox="0 0 24 24" role="img" aria-label="moon">
      <path
        d="M13.6 2.6a9.6 9.6 0 1 1-11 13.5c5.5 1.3 10.9-1.6 12-6.600.5-2.400.1-4.8-1-6.9z"
        fill="#4c7fdb"
        stroke="#1f479b"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <svg className={className} viewBox="0 0 24 24" role="img" aria-label="sun">
      <circle cx="12" cy="12" r="10.2" fill="#f3b03d" stroke="#b7602f" strokeWidth="1.5" />
    </svg>
  )
}

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' } as const

export const BackIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...line}>
    <path d="M21 12H4M11 5l-7 7 7 7" />
  </svg>
)
export const HelpIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...line}>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.3 9.3a2.8 2.8 0 1 1 4.2 2.4c-1 .6-1.5 1.1-1.5 2.2M12 17v.01" />
  </svg>
)
export const CloseIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden {...line}>
    <path d="M5 5l14 14M19 5L5 19" />
  </svg>
)
export const ClockIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden {...line}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 6.5V12l3.5 2" />
  </svg>
)
export const LockIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden {...line}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
)
export const ChevronIcon = () => (
  <svg className="chevron" viewBox="0 0 24 24" width="20" height="20" aria-hidden {...line}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)
