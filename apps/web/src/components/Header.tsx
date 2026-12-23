import { BackIcon, HelpIcon } from './Icons.tsx'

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
          <img src="/icon.svg" alt="" width="18" height="18" />
          Tango
        </span>
        <button className="icon-button push-right" onClick={onHelp} aria-label="How to play">
          <HelpIcon />
        </button>
      </div>
    </header>
  )
}
