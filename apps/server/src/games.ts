import type { DatabaseSync } from 'node:sqlite'
import type { Board, Game, Run } from '@tango/shared/types'

export type RankedRun = Run & { playerId: number; name: string }

/** Where games are kept. Implement this again to move off SQLite. */
export interface GameRepository {
  find(playerId: number, key: string): Game | null
  save(playerId: number, game: Game): void
  /** Keys of every puzzle this player has ever solved. */
  solvedKeys(playerId: number): string[]
  /** Everyone's best run at one puzzle, fastest first. */
  bestRuns(key: string): RankedRun[]
}

type Row = {
  key: string
  board: string
  elapsed_ms: number
  hints_used: number
  status: Game['status']
  best_ms: number | null
  best_hints: number | null
}

const toGame = (row: Row): Game => ({
  key: row.key,
  board: [...row.board].map(Number) as Board,
  elapsedMs: row.elapsed_ms,
  hintsUsed: row.hints_used,
  status: row.status,
  best: row.best_ms === null ? null : { ms: row.best_ms, hints: row.best_hints ?? 0 },
})

export class SqliteGameRepository implements GameRepository {
  readonly #db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.#db = db
  }

  find(playerId: number, key: string): Game | null {
    const row = this.#db.prepare('SELECT * FROM games WHERE player_id = ? AND key = ?').get(playerId, key)
    return row ? toGame(row as unknown as Row) : null
  }

  save(playerId: number, game: Game): void {
    this.#db
      .prepare(
        `INSERT INTO games (player_id, key, board, elapsed_ms, hints_used, status, best_ms, best_hints)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (player_id, key) DO UPDATE SET board = excluded.board, elapsed_ms = excluded.elapsed_ms,
           hints_used = excluded.hints_used, status = excluded.status, best_ms = excluded.best_ms,
           best_hints = excluded.best_hints, updated_at = CURRENT_TIMESTAMP`,
      )
      .run(
        playerId,
        game.key,
        game.board.join(''),
        game.elapsedMs,
        game.hintsUsed,
        game.status,
        game.best?.ms ?? null,
        game.best?.hints ?? null,
      )
  }

  solvedKeys(playerId: number): string[] {
    const rows = this.#db.prepare('SELECT key FROM games WHERE player_id = ? AND best_ms IS NOT NULL').all(playerId)
    return rows.map((row) => String(row.key))
  }

  bestRuns(key: string): RankedRun[] {
    const rows = this.#db
      .prepare(
        `SELECT player_id AS playerId, name, best_ms AS ms, best_hints AS hints
         FROM games JOIN players ON players.id = player_id
         WHERE key = ? AND best_ms IS NOT NULL AND name IS NOT NULL
         ORDER BY best_ms, best_hints, player_id`,
      )
      .all(key)
    return rows.map((row) => ({ ...row }) as unknown as RankedRun)
  }
}
