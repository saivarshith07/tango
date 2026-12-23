import { useState } from 'react'
import { DIFFICULTIES, LAST_LEVEL, difficultyOf, isOpen, nextLevelAt } from '@tango/shared/catalog'
import type { Overview } from '@tango/shared/types'
import { api } from '../lib/api.ts'
import { goTo } from '../lib/route.ts'
import { useAction } from '../lib/useAction.ts'
import { useLoad } from '../lib/useLoad.ts'
import { LockIcon } from './Icons.tsx'
import { LoadFailure } from './Notice.tsx'

const PAGE = 50
const DAILY_LABEL = { new: "Play today's puzzle", playing: "Resume today's puzzle", solved: "See today's results" }

/** The home page. */
type Props = { name: string; admin: boolean; onSignedOut: () => void }

export function LevelsScreen({ name, admin, onSignedOut }: Props) {
  const overview = useLoad(api.overview)
  if (overview.status === 'loading') return <main className="page" />
  if (overview.status === 'failed') {
    return <LoadFailure failure={overview} onRetry={overview.reload} onSignedOut={onSignedOut} />
  }
  return (
    <main className="page">
      <Levels overview={overview.data} />
      <Account name={name} admin={admin} onSignedOut={onSignedOut} />
    </main>
  )
}

function Levels({ overview }: { overview: Overview }) {
  const { level: current, skipped, daily } = overview
  const [first, setFirst] = useState(() => current - ((current - 1) % PAGE))
  const last = Math.min(first + PAGE - 1, LAST_LEVEL)
  return (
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
          {DAILY_LABEL[daily.status]}
        </button>
      </div>
      <section className="difficulty" aria-labelledby="difficulty-title">
        <h2 id="difficulty-title">Jump to a difficulty</h2>
        <div>
          {DIFFICULTIES.map((difficulty) => {
            const next = nextLevelAt(difficulty, overview)
            return (
              <button key={difficulty} className="pill outline" disabled={next === null} onClick={() => goTo(`/levels/${next}`)}>
                {difficulty}
                <small>{next === null ? 'All solved' : `Level ${next.toLocaleString()}`}</small>
              </button>
            )
          })}
        </div>
      </section>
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
          const state = stateOf(level, current, skipped)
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
  )
}

function stateOf(level: number, current: number, skipped: number[]) {
  if (level === current) return 'current'
  if (!isOpen(level, current)) return 'locked'
  return level > current || skipped.includes(level) ? 'open' : 'solved'
}

function Account({ name, admin, onSignedOut }: Props) {
  const { run, busy } = useAction()
  return (
    <p className="account">
      Playing as <b>{name}</b>
      <button onClick={() => goTo('/name')}>Change name</button>
      {admin && <button onClick={() => goTo('/friends')}>Friends</button>}
      <button disabled={busy} onClick={() => run(() => api.logout().then(onSignedOut))}>
        Sign out
      </button>
    </p>
  )
}
