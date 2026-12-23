import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { getHint } from '@tango/shared/hints'
import { api, type OpenGame } from './api.ts'
import { gameReducer, hintIsFree, startState } from './gameReducer.ts'
import { Saver, type SaveStatus } from './saver.ts'

const TICK_MS = 250
const CLOCK_SAVE_MS = 10_000

/** Without a cost, hints alone would win every leaderboard. */
export const HINT_COST_MS = 15_000

/** The screen only redraws when the time it shows changes. */
const wholeSeconds = (ms: number) => Math.floor(ms / 1000) * 1000

/** Runs one game: moves, the clock, and saving both to the server. */
export function useGame(opened: OpenGame) {
  const { key } = opened.game
  const [state, dispatch] = useReducer(gameReducer, opened, startState)
  const [elapsedMs, setElapsedMs] = useState(() => wholeSeconds(opened.game.elapsedMs))
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  const [saver] = useState(() => new Saver((snapshot) => api.save(key, snapshot), setSaveStatus))
  const clock = useRef(opened.game.elapsedMs)
  const latest = useRef(state)
  latest.current = state

  const save = useCallback(() => {
    const { board, hintsUsed } = latest.current
    saver.queue({ board, hintsUsed, elapsedMs: Math.round(clock.current) })
  }, [saver])

  const queued = useRef({ board: state.board, hintsUsed: state.hintsUsed })
  useEffect(() => {
    const { board, hintsUsed } = state
    if (board === queued.current.board && hintsUsed === queued.current.hintsUsed) return
    queued.current = { board, hintsUsed }
    setSaveStatus((status) => (status === 'retrying' ? status : 'saving'))
    save()
  }, [state, save])

  // The clock stops while the tab is hidden and once the puzzle is solved.
  useEffect(() => {
    if (state.solved) return
    let last = performance.now()
    const tick = setInterval(() => {
      const now = performance.now()
      if (!document.hidden) clock.current += Math.min(now - last, TICK_MS * 8)
      last = now
      setElapsedMs(wholeSeconds(clock.current))
    }, TICK_MS)
    const autosave = setInterval(() => !document.hidden && save(), CLOCK_SAVE_MS)
    const saveIfPlaying = () => !latest.current.solved && save()
    const onHide = () => document.hidden && saveIfPlaying()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', saveIfPlaying)
    return () => {
      clearInterval(tick)
      clearInterval(autosave)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', saveIfPlaying)
      saveIfPlaying()
    }
  }, [state.solved, save])

  const showHint = () => {
    const hint = getHint(state.puzzle, state.board)
    if (!hint) return
    if (!hintIsFree(state)) {
      clock.current += HINT_COST_MS
      setElapsedMs(wholeSeconds(clock.current))
    }
    dispatch({ type: 'hint', hint })
  }

  return { state, dispatch, elapsedMs, saveStatus, showHint }
}
