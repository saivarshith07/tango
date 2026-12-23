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
- **Progress** is one row per player and puzzle in Postgres: board, time, hints, and the best run. A player's level is
  their highest solved level plus one, and the streak comes from solved daily puzzles, so neither can drift out of step.
- **Levels** open one by one, but the first medium (11) and hard (31) levels are always open, so nobody has to start
  with the easy ones. New players say how well they know the game and start at level 1, 11 or 31. Skipped levels stay
  open and unsolved.
- **Signing in** starts with the email (`accounts.ts`). A new player then sets up their account on one page: name,
  phone number and how well they know the game. A returning player types only their phone number, which works as their
  password. The admin sets a real password in its place. Ten tries are allowed every 15 minutes. Phone numbers and sessions are stored hashed. The browser keeps the
  login token in `localStorage`, and it lasts 180 days.
- **Scores** rank each puzzle by best time. A hint adds 15 seconds. Players see each other's names, never emails.
- **The server decides** whether a board is solved and which levels are open.

Online, Tango is invite-only: the admin adds friends' emails on the Friends page, and removing one signs them out at
once. No message is sent, so share the link yourself. Locally, anyone can sign in with any email, and the database is a folder on your computer (`data/local-db`). It is real
Postgres running inside Node, so there is nothing to install.

## Deploy

The site runs free on Vercel, with a free Supabase database. Each push to `main` deploys. Vercel runs
`npm run build:vercel`, which makes any missing tables and writes the pages and the API to `.vercel/output`.

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | Required. Supabase's "Transaction pooler" connection string. |
| `TANGO_ADMIN_EMAIL` | Required. Your own email. You can always sign in, and you invite everyone else. |

The tables are in a schema called `tango`, because Supabase puts the `public` one on the internet. That also lets Tango
share a Supabase project with another app: give it a login of its own that can only use that schema.

```sql
create role tango_app login password 'CHOOSE-ONE';
create schema tango authorization tango_app;
```

Its user name in the connection string is then `tango_app.<project ref>`. The function runs in
Mumbai (`REGION` in `apps/server/buildVercel.ts`), so make the Supabase project there too.

## Limits

- Supabase pauses a free project after about a week without visits. Resume it from its dashboard; nothing is lost.
  Free projects have no automatic backups.
- Typing an email on the sign-in page shows whether it is invited and whether it has an account, and a joined
  player's name.
- Nobody checks that an email or phone number is really yours. Whoever signs in first with an invited email gets it, and
  anyone who knows both can sign in as you. That's fine for a game among friends, not for anything private.
- If someone changes their number, clear the old one and their next sign-in sets the new one:
  `UPDATE tango.players SET phone_hash = NULL WHERE email = 'them@example.com';`
- Times are measured in the browser, so a determined player could fake one.
- If the same game is open on two devices, the last move wins.
- Undo history is lost on reload. The board, time and hint count are kept.
- Playing needs a connection. Moves made while it's down are saved when it returns, if the page stays open.
