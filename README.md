# Tango

A private sun-and-moon logic puzzle for you and people you invite: one daily puzzle, plus levels that get harder.

## Run it

Needs Node 24 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5280. To play on a phone on the same Wi-Fi, use `npm run phone` instead and open the
`Network` address it prints. `npm test` runs the tests, `npm run typecheck` checks types.

## How it fits together

One repo with npm workspaces. Run every command from the top folder.

| Folder | What it does |
| --- | --- |
| `packages/shared/` | The rules, solver, hints and puzzle generator. Used by both apps as `@tango/shared`. |
| `apps/server/` | Hono API. `app.ts` handles HTTP, `service.ts` the game rules for progress, `games.ts` and `accounts.ts` storage. |
| `apps/web/` | React app. `gameReducer.ts` holds every move, `saver.ts` sends saves in order. |

- **Puzzles** aren't stored. Each one is generated from its name (`level:7`, `daily:2026-12-23`), so it is always
  the same puzzle for everyone. There are 99,999 levels. Changing `packages/shared/src/generator.ts` changes existing puzzles,
  including half-finished ones.
- **Progress** is one row per player and puzzle in SQLite: board, time, hints, and the best run. A player's level is
  their highest solved level plus one, and the streak comes from solved daily puzzles, so neither can drift out of step.
- **Levels** open one by one, but the first medium (11) and hard (31) levels are always open, so nobody has to start
  with the easy ones. Skipped levels stay open.
- **Signing in** takes an email and a phone number (`accounts.ts`). The first sign-in for an email sets its number, and
  after that it has to match. Ten tries are allowed every 15 minutes. Phone numbers and sessions are stored hashed.
  The browser keeps the login token in `localStorage`, and it lasts 180 days.
- **Scores** rank each puzzle by best time. A hint adds 15 seconds. Players see each other's names, never emails.
- **The server decides** whether a board is solved and which levels are open.
- To use another database, write a second `GameRepository` and replace the SQL in `accounts.ts`.

Locally, anyone can sign in with any email.

## Deploy

Any host that runs a Dockerfile and has a persistent disk will do. The Dockerfile has not been tried yet.

Settings go in the host's environment. To try them locally, copy `.env.example` to `.env`.

| Setting | Value |
| --- | --- |
| `TANGO_INVITED_EMAILS` | Required. Who may sign in, separated by commas. Removing someone signs them out. |
| `TANGO_DB` | Database file. The Dockerfile uses `/data/tango.db`, so mount the disk at `/data`. |
| `PORT` | Defaults to 8787. |

Serve the site over HTTPS, or phone numbers and login tokens travel unprotected. Without a persistent disk, progress is
lost on every deploy.

## Limits

- Nobody checks that an email or phone number is really yours. Whoever signs in first with an invited email gets it, and
  anyone who knows both can sign in as you. That's fine for a game among friends, not for anything private.
- If someone changes their number, clear the old one and their next sign-in sets the new one:
  `UPDATE players SET phone_hash = NULL WHERE email = 'them@example.com';`
- Times are measured in the browser, so a determined player could fake one.
- If the same game is open on two devices, the last move wins.
- Undo history is lost on reload. The board, time and hint count are kept.
- Playing needs a connection. Moves made while it's down are saved when it returns, if the page stays open.
