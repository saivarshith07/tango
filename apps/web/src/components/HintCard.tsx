import type { ReactNode } from 'react'
import type { Hint } from '@tango/shared/hints'
import { SUN } from '@tango/shared/types'
import { Moon, Sun } from './Rules.tsx'

const REASONS: Record<Hint['rule'], ReactNode> = {
  mistake: 'The highlighted cell is not right yet.',
  three: (
    <>
      There can't be more than 2 <Sun /> or 2 <Moon /> side by side.
    </>
  ),
  balance: (
    <>
      Every row and column holds as many <Sun /> as <Moon />, and one of them is used up here.
    </>
  ),
  sign: 'Look at the sign between these two cells: = means they match, × means they are opposites.',
  line: 'Try every way to finish this line. The highlighted cell comes out the same each time.',
}

export function HintCard({ hint, onApply, onClose }: { hint: Hint; onApply: () => void; onClose: () => void }) {
  return (
    <section className="card" aria-live="polite">
      <p>{REASONS[hint.rule]}</p>
      <p>So the highlighted cell must be a {hint.value === SUN ? <Sun /> : <Moon />}.</p>
      <div className="card-actions">
        <button className="pill outline-blue" onClick={onApply}>
          Show me
        </button>
        <button className="pill plain" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  )
}
