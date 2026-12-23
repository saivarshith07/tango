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
- **Signing in** is a 6-digit code by email (`accounts.ts`). Codes last 10 minutes and allow 5 tries. Codes and
  sessions are stored hashed.
- **Scores** rank each puzzle by best time. A hint adds 15 seconds. Players see each other's names, never emails.
- **The server decides** whether a board is solved and which levels are open.
- To use another database, write a second `GameRepository` and replace the SQL in `accounts.ts`.

Locally, anyone can sign in with any email, and the code is printed in the terminal instead of being emailed.

## Deploy

Any host that runs a Dockerfile and has a persistent disk will do. The Dockerfile has not been tried yet.

Settings go in the host's environment. To try them locally, copy `.env.example` to `.env`.

| Setting | Value |
| --- | --- |
| `TANGO_INVITED_EMAILS` | Required. Who may sign in, separated by commas. Removing someone signs them out. |
| `SMTP_URL`, `MAIL_FROM` | Required. The account that sends the codes. |
| `TANGO_DB` | Database file. The Dockerfile uses `/data/tango.db`, so mount the disk at `/data`. |
| `PORT` | Defaults to 8787. |

A Gmail account can send the codes: turn on 2-step verification, create an app password, and use
`smtps://you%40gmail.com:APP_PASSWORD@smtp.gmail.com`.

The site must be served over HTTPS, or the browser won't keep you signed in. Without a persistent disk, progress is
lost on every deploy.

## Limits

- Times are measured in the browser, so a determined player could fake one.
- If the same game is open on two devices, the last move wins.
- Undo history is lost on reload. The board, time and hint count are kept.
- Playing needs a connection. Moves made while it's down are saved when it returns, if the page stays open.
