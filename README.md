# Inventory Scheduler

One shared booking calendar for a studio's gear, rooms, and crew. Teams work
off the same shelf of cameras, lenses, lights and the same studio floors.
This is the single place where a slot gets claimed once and stays claimed:
taken windows are hard-locked for everyone, with no overwrite path.

## What it does

- **Sign in like any company app**: email and password, or "Sign in with Google".
  With a company domain set, colleagues can sign themselves up with Google (they
  start as Members in the Guest team). Forgotten passwords are reset with an
  emailed one-time link; new people can be invited by email to set their own.
- **Shared calendar**: Day, Week and Month views. Overlapping bookings show as one
  block with each booking in its own colour; multi-day bookings sit in an
  "All day" row. On phones the day view is the landing page, the week view lists
  each day's cards, and the month view shows dots per day.
- **Gear, rooms and people in one booking**: pick the window, tick the gear,
  add the crew. Gear is hard-locked; anyone can report its condition (good,
  needs a check, damaged, in repair, missing).
- **Google Calendar sync**: each person gets a separate "Praper Studio" calendar
  that follows every booking they're on.
- **Emails each person tunes**: added, changed, cancelled, reminders (3 days,
  1 day, 3 hours, 1 hour before), and an optional morning agenda. Admins can
  edit the wording of every email with a live preview. All times are 12-hour.
- **Bell**: in-app notifications for the last 3 days, with an unread count.
- **Roles**: Member (book, edit own bookings and ones they're on), Lead (manage
  everything except the email account, security and core settings), Admin
  (everything, plus Logs and the full backup).
- **Logs**: every change, who made it and when, visible to admins only.
  **Outbox**: every email sent, for leads and admins.
- **Live**: open screens update on their own within seconds; no refresh needed.
- **Import / export**: CSV in and out for gear, bookings and people, plus a
  full JSON backup.

## Conflict rules, plainly

Gear and rooms are **hard-locked**: if any item in your booking is already
held in that window, the save is refused and you see who holds it and when.
People are **soft**: a producer can be on two overlapping bookings. They get a
heads-up before saving, not a block.

## The look

A studio-grade interface built for both ends of the day: a full desktop
command center (calendar canvas, live sidebar cards, quick search) and a
phone layout that puts today's schedule a thumb away. Dark and light themes
both ship first-class, and the sign-in screen runs an animated brand
backdrop.

## How it runs

Two containers, managed with docker compose:

- **scheduler** — the app (Next.js), built from the Dockerfile in this repo.
- **db** — PostgreSQL 16. Its data lives in `./data/pg` on the host, so
  bookings survive restarts and image updates. The port is deliberately not
  published; only the app container can reach it.

On every boot the app applies the database schema (additive-only: if a schema
change would destroy data, the container refuses to start instead of deleting
bookings) and tops up the reference data — teams, booking types, the gear
list and a spread of sample bookings. The seed is idempotent and never
touches bookings you created yourself. A reminder worker runs inside the app
process and sends scheduled email reminders.

## Requirements

- Any Linux server — Ubuntu 22.04 / 24.04 is the reference. 2 GB RAM minimum;
  4 GB makes the first build more comfortable.
- Docker Engine with the compose plugin.
- git, for pulling updates later.

## First deploy

```bash
git clone <repo-url>
cd Inventory-Scheduler
cp .env.example .env
```

Edit `.env` (the file has comments for every key). The four that matter:

| Key | What to put |
| --- | --- |
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` — letters and digits only (it is embedded in a connection URL; symbols break it) |
| `NEXTAUTH_SECRET` | `openssl rand -base64 32` |
| `NEXTAUTH_URL` | the address people will open in a browser, e.g. `http://203.0.113.10:3000` or `https://inventory.example.com` |
| `BIND_HOST` | `127.0.0.1` when a TLS reverse proxy runs on the same machine (default); `0.0.0.0` to expose port 3000 directly |

Then:

```bash
docker compose up -d --build      # first build takes a few minutes
docker compose logs -f scheduler  # watch until the boot settles, then Ctrl+C
```

Open `NEXTAUTH_URL` in a browser. The **first visitor creates the first
admin account** on the setup screen — name, email, password of 8+
characters. After that the screen locks for good and every further account
is created by an admin from the People panel.

Optional, in rough order of usefulness:

- **Email** — SMTP in Settings → Email inside the app (or fill
  `SMTP_*` in `.env` before starting). Gmail needs an App Password.
- **HTTPS + domain** — point a domain at the server and put Caddy or nginx
  in front of `127.0.0.1:3000`; keep `BIND_HOST=127.0.0.1`.
- **Google sign-in / calendar mirror** — fill `GOOGLE_CLIENT_ID` /
  `GOOGLE_CLIENT_SECRET` in `.env`. Without them the app is password-only.
- **Bulk import from a sheet** — see the command in the header comment of
  `scripts/import-from-sheet.mjs`.

## Day-to-day

```bash
docker compose ps                                  # what is running
docker compose logs -f scheduler                   # follow app logs
docker compose restart                             # restart both containers
docker compose down                                # stop (data in ./data/pg survives)
docker compose up -d                               # start again

# Update to a newer version:
git pull
docker compose up -d --build

# Backup (run from the repo directory; date-stamped file):
mkdir -p backups
docker compose exec db pg_dump -U scheduler scheduler > "backups/scheduler-$(date +%F).sql"

# Restore a backup into an empty database:
docker compose exec -T db psql -U scheduler -d scheduler < backups/scheduler-YYYY-MM-DD.sql
```

If you changed `POSTGRES_USER` / `POSTGRES_DB` in `.env`, use those values
in the backup and restore commands instead of `scheduler`.

**Password resets.** Normal case: an admin resets a member's password from
the People panel inside the app. Break-glass — nobody can sign in at all:

```bash
docker cp scripts/reset-password.mjs "$(docker compose ps -q scheduler)":/app/reset-password.mjs
docker compose exec scheduler node /app/reset-password.mjs you@company.com
```

## Never do

- Never delete `./data/pg` — that is the live database.
- Never commit `.env` (it is gitignored; it holds the database password and
  the signing secret). Rotate `NEXTAUTH_SECRET` if it ever leaks.
- Don't publish port 5432 of the db service — the compose network is the
  only path to the database by design.

## Self-check

`bash scripts/verify.sh` checks secrets hygiene, the booking-overlap guards,
lint and build. It needs Node on the machine you run it on — handy on a dev
machine, not needed on the server.
