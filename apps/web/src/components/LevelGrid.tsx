import { useState } from 'react'
import { LAST_LEVEL, levelState, type LevelState } from '@tango/shared/catalog'
import type { Overview } from '@tango/shared/types'
import { goTo } from '../lib/route.ts'
import { LockIcon } from './Icons.tsx'

const PAGE = 50
const ROW = 5
const LABEL: Record<LevelState, string> = { current: 'current', locked: 'locked', open: 'open', solved: 'solved', passed: 'marked done' }

/** Every level, a page at a time. */
export function LevelGrid({ overview }: { overview: Overview }) {
  const { level: current, startLevel } = overview
  // Opens on the row of the level you're on, so it's the first thing in the grid.
  const [first, setFirst] = useState(() => current - ((current - 1) % ROW))
  const last = Math.min(first + PAGE - 1, LAST_LEVEL)
  return (
    <>
      <nav className="pager" aria-label="Levels">
        <button className="pill small" disabled={first === 1} onClick={() => setFirst(Math.max(1, first - PAGE))}>
          Previous
        </button>
        <span>
          {first.toLocaleString()} to {last.toLocaleString()}
        </span>
        <button className="pill small" disabled={last === LAST_LEVEL} onClick={() => setFirst(first + PAGE)}>
          Next
        </button>
      </nav>
      <ol className="level-grid">
        {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((level) => {
          const state = levelState(level, overview)
          return (
            <li key={level}>
              <button
                className={`level ${state}`}
                disabled={state === 'locked'}
                aria-label={`Level ${level}, ${LABEL[state]}`}
                onClick={() => goTo(`/levels/${level}`)}
              >
                {state === 'locked' ? <LockIcon /> : level}
              </button>
            </li>
          )
        })}
      </ol>
      {startLevel > 1 && (
        <p className="muted grid-note">
          Levels 1 to {startLevel - 1} are marked done because you started at level {startLevel}. You can still play them.
        </p>
      )}
    </>
  )
}
