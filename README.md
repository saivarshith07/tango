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

On your own computer anyone can sign in with any email. The sign-in code is shown in the terminal, where online it
is emailed. The data is kept in `data/local-db`.

## How it fits together

One repo with npm workspaces. Run every command from the top folder.

| Folder | What it does |
| --- | --- |
| `packages/shared/` | The rules, solver, hints and puzzle generator, as `@tango/shared`. |
| `apps/web/` | The website, in React. `gameReducer.ts` holds every move, `saver.ts` sends saves in order. |
| `apps/backend/tango.sql` | The whole backend: tables, and the database functions the website calls. Runs in Supabase. |
| `apps/backend/src/` | A stand-in for Supabase on your own computer, running that same SQL, and the backend's tests. |

- **There is no server.** The website is plain files on GitHub Pages. It calls the `tango_` functions in `tango.sql`
  through Supabase's API, and they do everything: signing in, saving, scores, invites.
- **Puzzles** aren't stored. The website builds each one from its name (`level:7`, `daily:2026-12-23`), so it is
  always the same puzzle for everyone. There are 99,999 levels. Changing `packages/shared/src/generator.ts` changes
  existing puzzles. A half-finished board for a puzzle that changed starts again.
- **Difficulty** follows LinkedIn's Tango: boards start with 4 to 12 cells filled in. Easy and medium need only the
  simple techniques; hard needs one to three moves that try every way to finish a line.
- **Progress** is one row per player and puzzle: board, time, hints, and the best run. A player's level is their
  highest solved level plus one, and the streak comes from solved daily puzzles, so neither can drift out of step.
- **Levels** open one by one, but the first medium (11) and hard (31) levels are always open, so nobody has to start
  with the easy ones. New players say how well they know the game and start at level 1, 11 or 31. Skipped levels stay
  open and unsolved. The database refuses saves to a locked level.
- **Signing in** is Supabase's own: the person types their email and then the code sent to it. Nothing else is
  asked, and Tango keeps no passwords. A new player then gives a name and says how well they know the game.
- **Invites.** Online, only the admin and the emails they add on the Friends page can sign in. Someone who isn't on
  the list is told so before any code is sent. Removing a friend shuts them out at once. No invitation is sent, so
  share the link yourself. The Friends page also shows the admin how far each friend has got.
- **Scores** rank each puzzle by best time. A hint adds 15 seconds. Players see each other's names, never emails.

## Put it online

The same way for every step: personal accounts, and nothing secret in this repo.

**1. Supabase**

1. In the SQL editor of a Supabase project, run `apps/backend/tango.sql`. It can share a project with another app: its
   tables are in a schema of their own, `tango`, which Supabase keeps off the internet.
2. Make yourself the admin. Run this with your own email, in lower case. Don't save it in this repo.
   `insert into tango.settings (admin_email) values ('YOUR-ADDRESS');`
3. In Authentication, open Hooks. Set the "Before User Created" hook to the Postgres function
   `public.tango_check_signup`. It lets in people on Tango's list, and hands everyone else to `public.check_invite`
   when another app on the project has one.
4. In Authentication, keep Email sign-in on with "Confirm email" on. The emails need a sender of your own (custom
   SMTP), and both templates, "Confirm sign up" and "Magic link or OTP", must show `{{ .Token }}` and no link.

**2. GitHub**

1. In the repo settings, under Pages, choose "GitHub Actions" as the source.
2. Under Secrets and variables, Actions, **Variables**, add `SUPABASE_URL` and `SUPABASE_KEY` (the publishable key).
3. Push to `main`. The tests run first, then the site is published.

The secret or `service_role` key must never be put in this repo, in GitHub variables or in the website.

After changing `tango.sql`, run the whole file in the SQL editor again. It only adds or replaces.

## Looking after it

- **Codes stop arriving:** check the email sender under Authentication in Supabase. Until it works, nobody new can
  sign in; people already signed in can keep playing.
- **The site stopped loading:** the Supabase project may be paused. Open it in the Supabase dashboard and resume it.
  Nothing is lost. A job in this repo calls the database twice a week to prevent that, but GitHub turns the job off
  after 60 days without a push.
- **Backups:** free Supabase projects have none.

## Limits

- Typing an email on the sign-in page shows whether it is invited.
- Every app on the Supabase project shares one sign-in service: the same sender, the same email wording and the same
  sign-up check.
- A result is as honest as the browser that sent it. The database checks that a solved board is a full grid that keeps
  the rules every puzzle shares, but only the website can check it against the puzzle's own signs and starting cells,
  and it measures the time. A determined player could fake both.
- If the same game is open on two devices, the last move wins.
- Undo history is lost on reload. The board, time and hint count are kept.
- Playing needs a connection. Moves made while it's down are saved when it returns, if the page stays open.
