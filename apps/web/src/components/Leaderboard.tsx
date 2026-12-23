import type { CSSProperties } from 'react'
import type { Score, Scores } from '@tango/shared/types'
import { formatTime, hintsLabel, initialsOf } from '../lib/format.ts'

export function Leaderboard({ top, you, players }: Scores) {
  const below = you && !top.some((score) => score.you) ? you : null
  return (
    <section className="leaderboard" aria-labelledby="leaderboard-title">
      <header>
        <h2 id="leaderboard-title">Global leaderboard</h2>
        {you && (
          <p>
            Your rank <b>{you.rank}</b> of {players}
          </p>
        )}
      </header>
      <ol>
        {top.map((score) => (
          <Row key={score.rank} score={score} />
        ))}
        {below && (
          <>
            <li className="gap" aria-hidden>
              ···
            </li>
            <Row score={below} />
          </>
        )}
      </ol>
      {players === 1 && you && (
        <p className="alone">Just you so far. Friends show up here once they sign in and finish this puzzle.</p>
      )}
    </section>
  )
}

function Row({ score }: { score: Score }) {
  const medal = ['gold', 'silver', 'bronze'][score.rank - 1]
  return (
    <li className={score.you ? 'you' : undefined}>
      <span className={medal ? `rank ${medal}` : 'rank'}>{score.rank}</span>
      <span className="avatar" style={{ '--hue': hueOf(score.name) } as CSSProperties} aria-hidden>
        {initialsOf(score.name)}
      </span>
      <span className="who">
        <span className="name">
          <span>{score.name}</span>
          {score.you && ' (you)'}
        </span>
        <span className={score.hints ? 'hints' : 'hints none'}>{hintsLabel(score.hints)}</span>
      </span>
      <b className="time">{formatTime(score.ms)}</b>
    </li>
  )
}

/** Gives each name its own steady colour. */
const hueOf = (name: string) => [...name].reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) % 360, 7)
