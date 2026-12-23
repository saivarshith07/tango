import { useState } from 'react'
import { LAST_LEVEL, difficultyOf } from '@tango/shared/catalog'
import type { Overview } from '@tango/shared/types'
import { api } from '../lib/api.ts'
import { goTo } from '../lib/route.ts'
import { useLoad } from '../lib/useLoad.ts'
import { LockIcon } from './Icons.tsx'
import { LoadFailure } from './Notice.tsx'

const PAGE = 50
const DAILY_LABEL = { new: "Play today's puzzle", playing: "Resume today's puzzle", solved: "See today's results" }

export function LevelsScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const overview = useLoad(api.overview)
  if (overview.status === 'loading') return <main className="page" />
  if (overview.status === 'failed') {
    return <LoadFailure failure={overview} onRetry={overview.reload} onSignedOut={onSignedOut} />
  }
  return <Levels current={overview.data.level} daily={overview.data.daily.status} />
}

function Levels({ current, daily }: { current: number; daily: Overview['daily']['status'] }) {
  const [first, setFirst] = useState(() => current - ((current - 1) % PAGE))
  const last = Math.min(first + PAGE - 1, LAST_LEVEL)
  return (
    <main className="page">
      <div className="levels">
        <h1>{LAST_LEVEL.toLocaleString()} levels</h1>
        <p className="muted">
          You're on level {current.toLocaleString()}, {difficultyOf({ kind: 'level', level: current })}.
        </p>
        <div className="level-actions">
          <button className="pill blue" onClick={() => goTo(`/levels/${current}`)}>
            Play level {current.toLocaleString()}
          </button>
          <button className="pill outline" onClick={() => goTo('/daily')}>
            {DAILY_LABEL[daily]}
          </button>
        </div>
        <nav className="pager" aria-label="Levels">
          <button className="pill small" disabled={first === 1} onClick={() => setFirst(first - PAGE)}>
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
            const state = level < current ? 'solved' : level === current ? 'current' : 'locked'
            return (
              <li key={level}>
                <button
                  className={`level ${state}`}
                  disabled={state === 'locked'}
                  aria-label={`Level ${level}, ${state}`}
                  onClick={() => goTo(`/levels/${level}`)}
                >
                  {state === 'locked' ? <LockIcon /> : level}
                </button>
              </li>
            )
          })}
        </ol>
      </div>
    </main>
  )
}
