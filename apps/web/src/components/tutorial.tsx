import type { ReactNode } from 'react'
import { EMPTY, MOON, SUN, type Mark, type Puzzle } from '@tango/shared/types'
import { Moon, Sun } from './Rules.tsx'

export const TUTORIAL_PUZZLE: Puzzle = {
  size: 4,
  givens: [
    EMPTY, EMPTY, MOON, EMPTY,
    EMPTY, EMPTY, EMPTY, EMPTY,
    EMPTY, EMPTY, MOON, EMPTY,
    MOON, EMPTY, EMPTY, EMPTY,
  ],
  edges: [
    { a: 1, b: 2, same: true },
    { a: 6, b: 7, same: false },
  ],
}

type Step = { text: ReactNode; because: number[]; move: { cell: number; value: Mark } | null }

export const STEPS: Step[] = [
  {
    text: (
      <p>
        Fill the whole grid with <Sun /> and <Moon />. Four quick moves show you every rule.
      </p>
    ),
    because: [],
    move: null,
  },
  {
    text: (
      <p>
        You can't have more than 2 <Sun /> or 2 <Moon /> side by side, across or down. A <Moon /> here would make 3, so
        it must be a <Sun />.
      </p>
    ),
    because: [2, 10],
    move: { cell: 6, value: SUN },
  },
  {
    text: (
      <p>
        Every row and column holds as many <Sun /> as <Moon />. This column already has both of its <Moon />.
      </p>
    ),
    because: [2, 6, 10],
    move: { cell: 14, value: SUN },
  },
  {
    text: (
      <p>
        Cells joined by <b>=</b> match, so this one is a <Moon /> too.
      </p>
    ),
    because: [2],
    move: { cell: 1, value: MOON },
  },
  {
    text: (
      <p>
        Cells joined by <b>×</b> are opposites, so next to a <Sun /> goes a <Moon />.
      </p>
    ),
    because: [6],
    move: { cell: 7, value: MOON },
  },
  {
    text: <p>That's every rule. Puzzles have one answer, and you never have to guess.</p>,
    because: [],
    move: null,
  },
]
