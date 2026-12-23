import { parseKey, puzzleFor } from '@tango/shared/catalog'
import { MOON, SUN, type Board, type Overview } from '@tango/shared/types'
import { formatTime } from '../lib/format.ts'
import { goTo } from '../lib/route.ts'

const ACTION = { new: "Play today's puzzle", playing: "Resume today's puzzle", solved: "See today's results" }

/** Today's puzzle, set apart from the levels so it's the first thing you see. */
export function TodayCard({ daily, streak }: Pick<Overview, 'daily' | 'streak'>) {
  const ref = parseKey(daily.key)
  if (ref?.kind !== 'daily') return null
  const day = new Date(`${ref.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  const status = {
    new: 'Not played yet',
    playing: `In progress, ${formatTime(daily.elapsedMs)} so far`,
    solved: `Solved in ${formatTime(daily.elapsedMs)}`,
  }[daily.status]
  return (
    <section className="today" aria-labelledby="today-title">
      <div>
        <p className="today-label">Daily puzzle · {day}</p>
        <h2 id="today-title">Today's puzzle</h2>
        <p>
          {status}
          {streak.current > 0 && ` · ${streak.current}-day streak`}
        </p>
      </div>
      <Preview cells={puzzleFor(ref).givens} />
      {/* Gold asks to be pressed; once solved there is nothing left to do, so the button goes quiet. */}
      <button className={daily.status === 'solved' ? 'pill light' : 'pill gold'} onClick={() => goTo('/daily')}>
        {ACTION[daily.status]}
      </button>
    </section>
  )
}

/** A small picture of the board as it starts. */
const Preview = ({ cells }: { cells: Board }) => (
  <div className="mini-board" aria-hidden>
    {cells.map((cell, i) => (
      <span key={i} className={cell === SUN ? 'sun' : cell === MOON ? 'moon' : undefined} />
    ))}
  </div>
)
