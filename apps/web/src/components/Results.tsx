import { useCallback } from 'react'
import { levelAfter, parseKey } from '@tango/shared/catalog'
import { api } from '../lib/api.ts'
import { formatTime, hintsLabel } from '../lib/format.ts'
import { goTo } from '../lib/route.ts'
import type { SaveStatus } from '../lib/saver.ts'
import { useAction } from '../lib/useAction.ts'
import { useLoad } from '../lib/useLoad.ts'
import { Leaderboard } from './Leaderboard.tsx'
import { ICON_URL } from './Icons.tsx'

type Props = {
  gameKey: string
  elapsedMs: number
  hintsUsed: number
  saveStatus: SaveStatus
  onReplay: () => Promise<void>
}

export function Results({ gameKey, elapsedMs, hintsUsed, saveStatus, onReplay }: Props) {
  const ref = parseKey(gameKey)
  return (
    <main className="slate start">
      <img src={ICON_URL} alt="" width="96" height="96" />
      <h1>{hintsUsed ? 'Solved!' : 'Solved, no hints!'}</h1>
      <p className="tagline">
        {ref?.kind === 'level' ? `Level ${ref.level}` : 'Daily puzzle'} in {formatTime(elapsedMs)}
        {hintsUsed > 0 && `, ${hintsLabel(hintsUsed).toLowerCase()}`}
      </p>
      {saveStatus === 'saved' ? (
        <Standings gameKey={gameKey} onReplay={ref?.kind === 'level' ? onReplay : null} />
      ) : (
        <p className="tagline" role="status">
          {saveStatus === 'refused' ? "This result couldn't be saved. Reload the page." : 'Saving your result…'}
        </p>
      )}
    </main>
  )
}

/** Only shown once the result is saved, so it always includes this game. */
function Standings({ gameKey, onReplay }: { gameKey: string; onReplay: (() => Promise<void>) | null }) {
  const standings = useLoad(useCallback(() => Promise.all([api.scores(gameKey), api.overview()]), [gameKey]))
  const { run, busy, error } = useAction()

  if (standings.status === 'loading') return <div className="loading" />
  if (standings.status === 'failed') {
    return (
      <div className="actions" role="alert">
        <p>{standings.message}</p>
        <button className="pill light" onClick={standings.reload}>
          Try again
        </button>
      </div>
    )
  }

  const [scores, overview] = standings.data
  const played = parseKey(gameKey)
  const next = played?.kind === 'level' ? levelAfter(played.level, overview) : overview.level
  return (
    <>
      <section className="standings">
        <h2>Personal</h2>
        <dl className="stats">
          <Stat label="Personal best" value={scores.you ? formatTime(scores.you.ms) : '–'} />
          <Stat label="Day streak" value={String(overview.streak.current)} />
        </dl>
      </section>
      <Leaderboard {...scores} />
      <div className="actions">
        <button className="pill light" onClick={() => goTo(`/levels/${next}`)}>
          Play level {next.toLocaleString()}
        </button>
        {onReplay && (
          <button className="pill outline-light" disabled={busy} onClick={() => run(onReplay)}>
            Play again
          </button>
        )}
        <button className="pill outline-light" onClick={() => goTo('/')}>
          Home
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  )
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
)
