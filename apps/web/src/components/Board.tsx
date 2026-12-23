import type { CSSProperties, KeyboardEvent } from 'react'
import { EMPTY, SUN, type Board as Cells, type Puzzle } from '@tango/shared/types'
import { MarkIcon } from './Icons.tsx'

type Props = {
  puzzle: Puzzle
  board: Cells
  violations?: Set<number>
  /** Dims the board except these cells, and outlines `target`. */
  spotlight?: { cells: number[]; target: number | null } | null
  celebrating?: boolean
  onTap?: (cell: number) => void
}

export function Board({ puzzle, board, violations, spotlight, celebrating, onTap }: Props) {
  const { size, givens, edges } = puzzle
  const describe = (cell: number) => {
    const mark = board[cell] === EMPTY ? 'empty' : board[cell] === SUN ? 'sun' : 'moon'
    const notes = `${givens[cell] ? ', fixed' : ''}${violations?.has(cell) ? ', breaks a rule' : ''}`
    return `Row ${Math.floor(cell / size) + 1}, column ${(cell % size) + 1}: ${mark}${notes}`
  }

  return (
    <div
      className={`board${celebrating ? ' celebrating' : ''}`}
      style={{ '--size': size } as CSSProperties}
      onKeyDown={(event) => moveFocus(event, size)}
    >
      {board.map((mark, cell) => {
        const lit = !spotlight || spotlight.cells.includes(cell) || spotlight.target === cell
        const classes = [
          'cell',
          givens[cell] && 'given',
          violations?.has(cell) && 'wrong',
          !lit && 'dim',
          spotlight?.target === cell && 'target',
        ]
        return (
          <button
            key={cell}
            className={classes.filter(Boolean).join(' ')}
            style={{ '--delay': `${(Math.floor(cell / size) + (cell % size)) * 45}ms` } as CSSProperties}
            aria-label={describe(cell)}
            aria-disabled={!onTap || givens[cell] !== EMPTY}
            onClick={() => onTap?.(cell)}
          >
            {mark !== EMPTY && <MarkIcon mark={mark} />}
          </button>
        )
      })}
      {edges.map(({ a, b, same }) => {
        const across = b === a + 1
        const left = (a % size) + (across ? 1 : 0.5)
        const top = Math.floor(a / size) + (across ? 0.5 : 1)
        return (
          <span
            key={`${a}-${b}`}
            className="sign"
            role="img"
            aria-label={`Cells ${across ? 'left and right' : 'above and below'} are ${same ? 'the same' : 'opposites'}`}
            style={{ left: `${(left / size) * 100}%`, top: `${(top / size) * 100}%` }}
          >
            <svg viewBox="0 0 12 12" aria-hidden>
              <path d={same ? 'M1.5 4h9M1.5 8h9' : 'M2 2l8 8M10 2l-8 8'} />
            </svg>
          </span>
        )
      })}
    </div>
  )
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>, size: number) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -size, ArrowDown: size }[event.key]
  if (!step) return
  const cells = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.cell')]
  const from = cells.indexOf(document.activeElement as HTMLButtonElement)
  const to = from + step
  const sameRow = Math.floor(from / size) === Math.floor(to / size)
  if (from < 0 || !cells[to] || (Math.abs(step) === 1 && !sameRow)) return
  event.preventDefault()
  cells[to].focus()
}
