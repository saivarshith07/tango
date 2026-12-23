import { useCallback } from 'react'
import { parseKey } from '@tango/shared/catalog'
import type { Score } from '@tango/shared/types'
import { api } from '../lib/api.ts'
import { formatTime } from '../lib/format.ts'
import { goTo } from '../lib/route.ts'
import type { SaveStatus } from '../lib/saver.ts'
import { useAction } from '../lib/useAction.ts'
import { useLoad } from '../lib/useLoad.ts'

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
      <img src="/icon.svg" alt="" width="96" height="96" />
      <h1>{hintsUsed ? 'Solved!' : 'Solved, no hints!'}</h1>
      <p className="tagline">
        {ref?.kind === 'level' ? `Level ${ref.level}` : 'Daily puzzle'} in {formatTime(elapsedMs)}
        {hintsUsed > 0 && `, ${hintsLabel(hintsUsed)}`}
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

  if (standings.status === 'loading') return null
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

  const [{ top, you }, { level, streak }] = standings.data
  const below = you && !top.some((score) => score.you) ? you : null
  return (
    <>
      <dl className="stats">
        <Stat label="Personal best" value={you ? formatTime(you.ms) : '–'} />
        <Stat label="Best" value={top[0] ? formatTime(top[0].ms) : '–'} />
        <Stat label="Day streak" value={String(streak.current)} />
      </dl>
      <ol className="scores" aria-label="Fastest times">
        {top.map((score) => (
          <ScoreRow key={score.rank} score={score} />
        ))}
        {below && <ScoreRow score={below} />}
      </ol>
      <div className="actions">
        <button className="pill light" onClick={() => goTo(`/levels/${level}`)}>
          Play level {level}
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

const ScoreRow = ({ score }: { score: Score }) => (
  <li className={score.you ? 'you' : undefined}>
    <span className="rank">{score.rank}</span>
    <span className="who">
      {score.name}
      {score.you && ' (you)'}
    </span>
    <span className="how">{score.hints ? hintsLabel(score.hints) : 'no hints'}</span>
    <b>{formatTime(score.ms)}</b>
  </li>
)

const hintsLabel = (hints: number) => `${hints} ${hints === 1 ? 'hint' : 'hints'}`

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
)
