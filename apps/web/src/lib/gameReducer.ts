import type { Hint } from '@tango/shared/hints'
import { isSolved } from '@tango/shared/rules'
import { EMPTY, type Board, type Cell, type Puzzle } from '@tango/shared/types'
import type { OpenGame } from './api.ts'

export type GameState = {
  puzzle: Puzzle
  board: Board
  history: Board[]
  hint: Hint | null
  hintsUsed: number
  /** The board the last hint was for. Opening that hint again is free. */
  hintedBoard: Board | null
  solved: boolean
}

export type GameAction =
  | { type: 'tap'; cell: number }
  | { type: 'undo' }
  | { type: 'clear' }
  | { type: 'hint'; hint: Hint }
  | { type: 'applyHint' }
  | { type: 'closeHint' }

export const startState = ({ puzzle, game }: OpenGame): GameState => ({
  puzzle,
  board: game.board,
  history: [],
  hint: null,
  hintsUsed: game.hintsUsed,
  hintedBoard: null,
  solved: game.status === 'solved',
})

export const hintIsFree = (state: GameState) => state.hintedBoard === state.board

export function gameReducer(state: GameState, action: GameAction): GameState {
  if (state.solved) return state
  switch (action.type) {
    case 'tap':
      return place(state, action.cell, ((state.board[action.cell] + 1) % 3) as Cell)
    case 'undo': {
      const board = state.history.at(-1)
      return board ? { ...state, board, history: state.history.slice(0, -1), hint: null } : state
    }
    case 'clear': {
      const dirty = state.board.some((cell, i) => cell !== state.puzzle.givens[i])
      return dirty ? move(state, state.puzzle.givens) : state
    }
    case 'hint':
      return {
        ...state,
        hint: action.hint,
        hintsUsed: state.hintsUsed + (hintIsFree(state) ? 0 : 1),
        hintedBoard: state.board,
      }
    case 'applyHint':
      return state.hint ? place(state, state.hint.cell, state.hint.value) : state
    case 'closeHint':
      return { ...state, hint: null }
  }
}

function place(state: GameState, cell: number, value: Cell): GameState {
  if (state.puzzle.givens[cell] !== EMPTY) return state
  return move(state, state.board.map((old, i) => (i === cell ? value : old)))
}

function move(state: GameState, board: Board): GameState {
  return {
    ...state,
    board,
    history: [...state.history, state.board],
    hint: null,
    solved: isSolved(state.puzzle, board),
  }
}
