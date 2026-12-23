import { useState } from 'react'
import { DIFFICULTIES, LAST_LEVEL, difficultyOf, levelState, nextLevelAt, type LevelState } from '@tango/shared/catalog'
import type { Overview } from '@tango/shared/types'
import { api } from '../lib/api.ts'
import { formatTime } from '../lib/format.ts'
import { goTo } from '../lib/route.ts'
import { useAction } from '../lib/useAction.ts'
import { useLoad } from '../lib/useLoad.ts'
import { ICON_URL, LockIcon } from './Icons.tsx'
import { LoadFailure } from './Notice.tsx'

const PAGE = 50
const ROW = 5
const STATE_LABEL: Record<LevelState, string> = { current: 'current', locked: 'locked', open: 'open', solved: 'solved', passed: 'marked done' }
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
  const { level: current, startLevel, daily, streak } = overview
  // The grid opens on the row of the level you're on, so it's the first thing in it.
  const [first, setFirst] = useState(() => current - ((current - 1) % ROW))
  const last = Math.min(first + PAGE - 1, LAST_LEVEL)
  return (
    <div className="levels">
      <Today daily={daily} streak={streak} />
      <h1>{LAST_LEVEL.toLocaleString()} levels</h1>
      <p className="muted">
        You're on level {current.toLocaleString()}, {difficultyOf({ kind: 'level', level: current })}.
      </p>
      <div className="level-actions">
        <button className="pill blue" onClick={() => goTo(`/levels/${current}`)}>
          Play level {current.toLocaleString()}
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
                aria-label={`Level ${level}, ${STATE_LABEL[state]}`}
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
    </div>
  )
}

/** Today's puzzle, set apart from the levels so it's the first thing you see. */
function Today({ daily, streak }: Pick<Overview, 'daily' | 'streak'>) {
  const status = {
    new: 'Not played yet',
    playing: `In progress, ${formatTime(daily.elapsedMs)} so far`,
    solved: `Solved in ${formatTime(daily.elapsedMs)}`,
  }[daily.status]
  return (
    <section className="today" aria-labelledby="today-title">
      <img src={ICON_URL} alt="" width="48" height="48" />
      <div>
        <h2 id="today-title">
          Today's puzzle <small>No. {daily.number}</small>
        </h2>
        <p>
          {status}
          {streak.current > 0 && ` · ${streak.current}-day streak`}
        </p>
      </div>
      <button className="pill light" onClick={() => goTo('/daily')}>
        {DAILY_LABEL[daily.status]}
      </button>
    </section>
  )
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
