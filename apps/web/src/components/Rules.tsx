import { MOON, SUN } from '@tango/shared/types'
import { ChevronIcon, MarkIcon } from './Icons.tsx'

export const Sun = () => <MarkIcon mark={SUN} className="inline-mark" />
export const Moon = () => <MarkIcon mark={MOON} className="inline-mark" />

export function Rules() {
  return (
    <details className="rules">
      <summary>
        How to play <ChevronIcon />
      </summary>
      <ul>
        <li>
          Fill every cell with a <Sun /> or a <Moon />.
        </li>
        <li>
          Never put more than 2 <Sun /> or 2 <Moon /> side by side, across or down.
        </li>
        <li>
          Every row and column holds as many <Sun /> as <Moon />.
        </li>
        <li>
          Cells joined by <b>=</b> match.
        </li>
        <li>
          Cells joined by <b>×</b> are opposites.
        </li>
        <li>There is one answer, and you never have to guess.</li>
      </ul>
    </details>
  )
}
