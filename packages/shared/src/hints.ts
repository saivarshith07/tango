import { nextDeduction, solveByLogic, type Rule } from './solver.ts'
import { EMPTY, type Board, type Mark, type Puzzle } from './types.ts'

export type Hint = { cell: number; value: Mark; rule: Rule | 'mistake'; because: number[] }

/** Points at a wrong cell first; otherwise the next move that logic forces. */
export function getHint(puzzle: Puzzle, board: Board): Hint | null {
  const solution = solveByLogic(puzzle)
  if (!solution) return null
  const wrong = board.findIndex((cell, i) => cell !== EMPTY && cell !== solution[i])
  if (wrong >= 0) return { cell: wrong, value: solution[wrong] as Mark, rule: 'mistake', because: [] }
  return nextDeduction(puzzle, board)
}
