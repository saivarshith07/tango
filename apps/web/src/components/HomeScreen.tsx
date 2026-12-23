import { DIFFICULTIES, difficultyOf, nextLevelAt } from '@tango/shared/catalog'
import type { Overview } from '@tango/shared/types'
import { api } from '../lib/api.ts'
import { goTo } from '../lib/route.ts'
import { useAction } from '../lib/useAction.ts'
import { useLoad } from '../lib/useLoad.ts'
import { LevelGrid } from './LevelGrid.tsx'
import { LoadFailure } from './Notice.tsx'
import { TodayCard } from './TodayCard.tsx'

type Props = { name: string; admin: boolean; onSignedOut: () => void }

/** The home page: today's puzzle, the level you're on, then every level. */
export function HomeScreen({ name, admin, onSignedOut }: Props) {
  const overview = useLoad(api.overview)
  if (overview.status === 'loading') return <main className="page" />
  if (overview.status === 'failed') {
    return <LoadFailure failure={overview} onRetry={overview.reload} onSignedOut={onSignedOut} />
  }
  const { level, daily, streak } = overview.data
  return (
    <main className="page">
      <div className="levels">
        <TodayCard daily={daily} streak={streak} />
        <h1>You're on level {level.toLocaleString()}</h1>
        <p className="muted difficulty-name">{difficultyOf({ kind: 'level', level })} difficulty</p>
        <div className="level-actions">
          <button className="pill blue" onClick={() => goTo(`/levels/${level}`)}>
            Play level {level.toLocaleString()}
          </button>
        </div>
        <DifficultyJump overview={overview.data} />
        <LevelGrid overview={overview.data} />
      </div>
      <Account name={name} admin={admin} onSignedOut={onSignedOut} />
    </main>
  )
}

/** Straight to the next unsolved level at each difficulty. */
function DifficultyJump({ overview }: { overview: Overview }) {
  return (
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
