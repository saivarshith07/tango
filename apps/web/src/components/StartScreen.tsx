import { api } from '../lib/api.ts'
import { formatTime } from '../lib/format.ts'
import { goTo } from '../lib/route.ts'
import { useAction } from '../lib/useAction.ts'
import { useLoad } from '../lib/useLoad.ts'
import { LoadFailure } from './Notice.tsx'

const DAILY_LABEL = { new: 'Start game', playing: 'Resume game', solved: 'See results' }

export function StartScreen({ name, onSignedOut }: { name: string; onSignedOut: () => void }) {
  const overview = useLoad(api.overview)
  const { run, busy, error } = useAction()
  const signOut = () => run(() => api.logout().then(onSignedOut))
  if (overview.status === 'loading') return <main className="slate" />
  if (overview.status === 'failed') {
    return <LoadFailure failure={overview} onRetry={overview.reload} onSignedOut={onSignedOut} />
  }
  const { daily, level, streak } = overview.data
  return (
    <main className="slate start">
      <img src="/icon.svg" alt="" width="128" height="128" />
      <h1>Tango</h1>
      <p className="tagline">Harmonize the grid</p>
      <p className="number">NO.{daily.number}</p>
      <div className="actions">
        <button className="pill light" onClick={() => goTo('/daily')}>
          {DAILY_LABEL[daily.status]}
        </button>
        <button className="pill outline-light" onClick={() => goTo('/levels')}>
          Levels · You're on level {level}
        </button>
      </div>
      <p className="start-note">
        {daily.status === 'solved' && `Today's puzzle solved in ${formatTime(daily.elapsedMs)}. `}
        {streak.current > 0 && `${streak.current}-day streak.`}
      </p>
      <p className="account">
        Playing as <b>{name}</b>
        <button onClick={() => goTo('/name')}>Change name</button>
        <button disabled={busy} onClick={signOut}>
          Sign out
        </button>
      </p>
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
