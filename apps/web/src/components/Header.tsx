import { BackIcon, HelpIcon, ICON_URL } from './Icons.tsx'

export function Header({ onBack, onHelp }: { onBack: (() => void) | null; onHelp: () => void }) {
  return (
    <header className="header">
      <div className="header-inner">
        {onBack && (
          <button className="icon-button" onClick={onBack} aria-label="Back">
            <BackIcon />
          </button>
        )}
        <span className="brand">
          <img src={ICON_URL} alt="" width="18" height="18" />
          Tango <span className="brand-by">(Varshith)</span>
        </span>
        <button className="icon-button push-right" onClick={onHelp} aria-label="How to play">
          <HelpIcon />
        </button>
      </div>
    </header>
  )
}
