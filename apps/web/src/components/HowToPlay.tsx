import { useEffect, useRef, useState } from 'react'
import { MOON, SUN } from '@tango/shared/types'
import { Board } from './Board.tsx'
import { CloseIcon } from './Icons.tsx'
import { STEPS, TUTORIAL_PUZZLE } from './tutorial.tsx'

export function HowToPlay({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(0)
  const [board, setBoard] = useState(TUTORIAL_PUZZLE.givens)
  const step = STEPS[index]

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  const place = () => {
    if (!step.move) return
    const { cell, value } = step.move
    setBoard(board.map((old, i) => (i === cell ? value : old)))
    setIndex(index + 1)
  }

  // One tap makes a sun, a second a moon, just like in the game.
  const tap = (cell: number) => {
    if (cell !== step.move?.cell) return
    if (step.move.value === SUN || board[cell] === SUN) place()
    else setBoard(board.map((old, i) => (i === cell ? SUN : old)))
  }

  return (
    <dialog ref={dialog} className="dialog" onCancel={onClose} aria-labelledby="help-title">
      <header>
        <h2 id="help-title">How to play Tango</h2>
        <button className="icon-button push-right" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
      </header>
      <div className="dialog-body">
        <Board
          puzzle={TUTORIAL_PUZZLE}
          board={board}
          spotlight={step.move && { cells: step.because, target: step.move.cell }}
          onTap={tap}
        />
        <section className="card" aria-live="polite">
          {step.text}
          {step.move ? (
            <>
              <p className="muted">
                {step.move.value === MOON ? 'Tap the highlighted cell twice for a moon.' : 'Tap the highlighted cell once for a sun.'}
              </p>
              <button className="pill outline-blue" onClick={place}>
                Show me
              </button>
            </>
          ) : (
            <button className="pill outline-blue" onClick={index === 0 ? () => setIndex(1) : onClose}>
              {index === 0 ? 'Start tutorial' : 'Got it'}
            </button>
          )}
        </section>
      </div>
    </dialog>
  )
}
