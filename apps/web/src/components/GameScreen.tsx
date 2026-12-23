import { useCallback, useEffect, useMemo, useState } from 'react'
import { parseKey } from '@tango/shared/catalog'
import { findViolations } from '@tango/shared/rules'
import type { Board as Cells, Puzzle } from '@tango/shared/types'
import { api, type OpenGame } from '../lib/api.ts'
import { formatTime } from '../lib/format.ts'
import { HINT_COST_MS, useGame } from '../lib/useGame.ts'
import { useLoad } from '../lib/useLoad.ts'
import { Board } from './Board.tsx'
import { HintCard } from './HintCard.tsx'
import { ClockIcon } from './Icons.tsx'
import { LoadFailure } from './Notice.tsx'
import { Results } from './Results.tsx'
import { Rules } from './Rules.tsx'

/** Gives you a moment to keep tapping before a broken rule is marked. */
const VIOLATION_DELAY_MS = 800
const CELEBRATION_MS = 1500

export function GameScreen({ gameKey, onSignedOut }: { gameKey: string; onSignedOut: () => void }) {
  const opened = useLoad(useCallback(() => api.open(gameKey), [gameKey]))
  if (opened.status === 'loading') return <main className="page" />
  if (opened.status === 'failed') {
    return <LoadFailure failure={opened} onRetry={opened.reload} onSignedOut={onSignedOut} />
  }
  return <Play opened={opened.data} onReplay={() => api.replay(gameKey).then(opened.reload)} />
}

function Play({ opened, onReplay }: { opened: OpenGame; onReplay: () => Promise<void> }) {
  const { state, dispatch, elapsedMs, saveStatus, showHint } = useGame(opened)
  const { puzzle, board, hint, history, solved } = state
  const violations = useSettledViolations(puzzle, board)
  const [celebrated, setCelebrated] = useState(solved)

  useEffect(() => {
    if (!solved) return
    const timer = setTimeout(() => setCelebrated(true), CELEBRATION_MS)
    return () => clearTimeout(timer)
  }, [solved])

  // The results replace the board on the same page, so start them at the top too.
  // The braces matter: newer browsers return a promise here, which React would try to run as a cleanup.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [celebrated])

  if (solved && celebrated) {
    return (
      <Results
        gameKey={opened.game.key}
        elapsedMs={elapsedMs}
        hintsUsed={state.hintsUsed}
        saveStatus={saveStatus}
        onReplay={onReplay}
      />
    )
  }

  const ref = parseKey(opened.game.key)
  const untouched = board.every((mark, cell) => mark === puzzle.givens[cell])
  return (
    <main className="page">
      <div className="game">
        <div className="game-bar">
          <span className="timer" role="timer" aria-label="Time">
            <ClockIcon /> {formatTime(elapsedMs)}
          </span>
          {ref?.kind === 'level' && <span className="muted">Level {ref.level}</span>}
          <button className="pill small" disabled={untouched || solved} onClick={() => dispatch({ type: 'clear' })}>
            Clear
          </button>
        </div>
        <Board
          puzzle={puzzle}
          board={board}
          violations={violations}
          spotlight={hint && { cells: hint.because, target: hint.cell }}
          celebrating={solved}
          onTap={(cell) => dispatch({ type: 'tap', cell })}
        />
        <div className="game-buttons">
          <button className="pill outline" disabled={!history.length || solved} onClick={() => dispatch({ type: 'undo' })}>
            Undo
          </button>
          <button className="pill outline" disabled={!!hint || solved} onClick={showHint}>
            Hint <small>+{HINT_COST_MS / 1000}s</small>
          </button>
        </div>
        {saveStatus === 'retrying' && (
          <p className="save-warning" role="status">
            Can't reach the server. Your moves aren't saved yet; still trying.
          </p>
        )}
        {saveStatus === 'refused' && (
          <p className="save-warning" role="status">
            This game can't be saved any more. Reload the page.
          </p>
        )}
        {hint ? (
          <HintCard
            hint={hint}
            onApply={() => dispatch({ type: 'applyHint' })}
            onClose={() => dispatch({ type: 'closeHint' })}
          />
        ) : (
          <Rules />
        )}
      </div>
    </main>
  )
}

/** Clears marks at once when fixed, but waits before showing new ones. */
function useSettledViolations(puzzle: Puzzle, board: Cells): Set<number> {
  const live = useMemo(() => findViolations(puzzle, board), [puzzle, board])
  const [shown, setShown] = useState(live)
  useEffect(() => {
    const timer = setTimeout(() => setShown(live), VIOLATION_DELAY_MS)
    return () => clearTimeout(timer)
  }, [live])
  return useMemo(() => shown.intersection(live), [shown, live])
}
