import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  setAsideSoloGames(db)
  replaceLoginCodes(db)
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id         INTEGER PRIMARY KEY,
      email      TEXT NOT NULL UNIQUE,
      name       TEXT,
      phone_hash TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      player_id  INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS games (
      player_id  INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
      key        TEXT NOT NULL,
      board      TEXT NOT NULL,
      elapsed_ms INTEGER NOT NULL,
      hints_used INTEGER NOT NULL,
      status     TEXT NOT NULL CHECK (status IN ('playing', 'solved')),
      best_ms    INTEGER,
      best_hints INTEGER,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (player_id, key)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS games_by_best ON games (key, best_ms) WHERE best_ms IS NOT NULL;
  `)
  return db
}

/** Before there were players, games had no owner. Keeps them for the first player to claim. */
function setAsideSoloGames(db: DatabaseSync) {
  const columns = db.prepare('PRAGMA table_info(games)').all()
  if (columns.length && !columns.some((column) => column.name === 'player_id')) {
    db.exec('ALTER TABLE games RENAME TO solo_games')
  }
}

/** Sign-in used to email a code. Players from then set their phone number on their next sign-in. */
function replaceLoginCodes(db: DatabaseSync) {
  db.exec('DROP TABLE IF EXISTS login_codes')
  const columns = db.prepare('PRAGMA table_info(players)').all()
  if (columns.length && !columns.some((column) => column.name === 'phone_hash')) {
    db.exec('ALTER TABLE players ADD COLUMN phone_hash TEXT')
  }
}

export function claimSoloGames(db: DatabaseSync, playerId: number) {
  if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'solo_games'`).get()) return
  db.prepare(
    `INSERT INTO games (player_id, key, board, elapsed_ms, hints_used, status, best_ms, best_hints)
     SELECT ?, key, board, elapsed_ms, hints_used, status,
       iif(status = 'solved', elapsed_ms, NULL), iif(status = 'solved', hints_used, NULL)
     FROM solo_games`,
  ).run(playerId)
  db.exec('DROP TABLE solo_games')
}

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
