import type { Board, Game, Run } from '@tango/shared/types'
import type { Database } from './database.ts'

export type RankedRun = Run & { playerId: number; name: string }

/** Where games are kept. */
export interface GameRepository {
  find(playerId: number, key: string): Promise<Game | null>
  /** Never overwrites a solved game, even when two saves arrive at the same moment. */
  save(playerId: number, game: Game): Promise<void>
  /** Puts a solved game back to its start. */
  restart(playerId: number, game: Game): Promise<void>
  /** Keys of every puzzle this player has ever solved. */
  solvedKeys(playerId: number): Promise<string[]>
  /** Everyone's best run at one puzzle, fastest first. */
  bestRuns(key: string): Promise<RankedRun[]>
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

export class PostgresGameRepository implements GameRepository {
  readonly #db: Database

  constructor(db: Database) {
    this.#db = db
  }

  async find(playerId: number, key: string): Promise<Game | null> {
    const [row] = await this.#db.query<Row>('SELECT * FROM tango.games WHERE player_id = $1 AND key = $2', [playerId, key])
    return row ? toGame(row) : null
  }

  save(playerId: number, game: Game) {
    return this.#write(playerId, game, 'playing')
  }

  restart(playerId: number, game: Game) {
    return this.#write(playerId, game, 'solved')
  }

  async solvedKeys(playerId: number): Promise<string[]> {
    const rows = await this.#db.query<{ key: string }>(
      'SELECT key FROM tango.games WHERE player_id = $1 AND best_ms IS NOT NULL',
      [playerId],
    )
    return rows.map((row) => row.key)
  }

  bestRuns(key: string): Promise<RankedRun[]> {
    return this.#db.query<RankedRun>(
      `SELECT player_id AS "playerId", name, best_ms AS ms, best_hints AS hints
       FROM tango.games JOIN tango.players ON players.id = player_id
       WHERE key = $1 AND best_ms IS NOT NULL AND name IS NOT NULL
       ORDER BY best_ms, best_hints, player_id`,
      [key],
    )
  }

  /** Replaces the stored game only while it still has the status `from`. */
  async #write(playerId: number, game: Game, from: Game['status']): Promise<void> {
    await this.#db.query(
      `INSERT INTO tango.games (player_id, key, board, elapsed_ms, hints_used, status, best_ms, best_hints)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (player_id, key) DO UPDATE SET board = excluded.board, elapsed_ms = excluded.elapsed_ms,
         hints_used = excluded.hints_used, status = excluded.status, best_ms = excluded.best_ms,
         best_hints = excluded.best_hints, updated_at = now()
       WHERE games.status = $9`,
      [
        playerId,
        game.key,
        game.board.join(''),
        game.elapsedMs,
        game.hintsUsed,
        game.status,
        game.best?.ms ?? null,
        game.best?.hints ?? null,
        from,
      ],
    )
  }
}
