# Deploying Inventory Scheduler to assets.prapermedia.in

About 15 minutes. You need a Linux server (amd64 or arm64) with Docker Engine 24+ and the
Compose plugin, outbound internet for the build, and the DNS A record for
`assets.prapermedia.in` pointing at the server.

## 0. Decide first: is there live data to keep?

If the current site at assets.prapermedia.in already has real bookings and users, bring them
across before the first start, or the new install starts empty.

- **It ran on this same server with this compose file:** keep the existing `./data/pg` folder
  next to `docker-compose.yml`. The data is reused, so skip to step 1.
- **It ran on Neon, Vercel or another Postgres:** dump it now:

  ```sh
  pg_dump --no-owner --no-acl "postgresql://USER:PASS@OLD-HOST/DB?sslmode=require" > live.sql
  ```

  Restore it in step 4 before the app starts.

## 1. Unpack and fill in `.env`

```sh
unzip inventory-scheduler-deploy.zip && cd inventory-scheduler
cp .env.example .env
openssl rand -hex 24      # -> POSTGRES_PASSWORD
openssl rand -base64 32   # -> NEXTAUTH_SECRET (reuse the old site's secret only if it is 32+ characters)
```

Edit `.env`:

| Key | Value |
| --- | --- |
| `POSTGRES_PASSWORD` | the hex string above |
| `NEXTAUTH_SECRET` | the base64 string above |
| `NEXTAUTH_URL` | `https://assets.prapermedia.in` (exactly; no trailing path) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from Google Cloud → APIs & Services → Credentials |
| `SEED_DEMO` | `false` (true adds fake crew and bookings that hold real gear) |
| `SMTP_*` | the Gmail address and its 16-character app password. Needed for invites, "forgot password" links and reminders. Can also be filled in later under Settings → Email |

The container checks these at boot. A missing, placeholder or short secret, or a non-https
URL, stops the container with a message saying what to fix. It never starts half-configured.

## 2. Google Cloud console

1. APIs & Services → Library: enable **Google Calendar API** (calendar sync needs it).
2. OAuth consent screen → Data access (scopes): add
   `https://www.googleapis.com/auth/calendar.app.created`. This lets the app create and
   manage only its own "Praper Studio" calendar; it can't read anyone's other events.
   If `prapermedia.in` is a Google Workspace domain, set the consent screen to **Internal**.
3. OAuth client → Authorised redirect URIs, add exactly:

```
https://assets.prapermedia.in/api/auth/callback/google
```

## 3. Build and start

With no web server on the box yet, the bundled Caddy gets HTTPS certificates automatically
(ports 80 and 443 must be open):

```sh
docker compose --profile tls up -d --build
```

If nginx or another proxy already terminates TLS, run `docker compose up -d --build` instead,
and proxy `assets.prapermedia.in` to `127.0.0.1:3000`. The proxy must **overwrite**
`X-Forwarded-For`, not append to it. For nginx, that is
`proxy_set_header X-Forwarded-For $remote_addr;`.

## 4. (Only if migrating) restore the old data

```sh
docker compose stop scheduler
docker compose exec -T db psql -U scheduler -d scheduler < live.sql
docker compose start scheduler
```

## 5. Check it

```sh
docker compose logs -f scheduler   # expect: preflight: ok ... then "Ready"
bash scripts/smoke-check.sh https://assets.prapermedia.in
```

Every line should say PASS.

**On a fresh install, open the site straight away and create the first admin.** Whoever opens
it first becomes admin. Then, in the app:

- Settings → General → App address = `https://assets.prapermedia.in`. Emails and calendar links
  use this.
- Settings → Security → Company email domains = `prapermedia.in`. With "Let colleagues sign up
  with Google" on (the default), anyone with a `@prapermedia.in` Google account can create their
  own account: they start as a Member in the Guest team with calendar sync on. Admins move them
  to Praper, Pave or Pratham under People.
- Settings → Email → Send test email, to confirm mail works.

Everyone who was signed in on the old site is signed out once. That is expected. People who
used Google before this release see "Reconnect Google Calendar" in their profile once; one
click grants the new calendar permission.

## Day-2 commands

```sh
# Back up (run daily from cron)
docker compose exec -T db pg_dump -U scheduler scheduler | gzip > backup-$(date +%F).sql.gz

# Update to a new version: bump `image:` tag in docker-compose.yml, then
docker compose up -d --build

# Roll back: set the previous tag back in docker-compose.yml, then
docker compose up -d

# Status / logs
docker compose ps
docker compose logs --tail 200 scheduler

# Locked out of every admin account: set a temporary password, then change it after signing in
docker compose run --rm --no-deps -v "$PWD/scripts:/s:ro" scheduler \
  node /s/reset-password.mjs admin@prapermedia.in --sql --password 'Temp-Pass-123' \
  | docker compose exec -T db psql -U scheduler -d scheduler
```

## Optional: ship a prebuilt image instead of building on the server

Build on any machine with the **same CPU architecture** as the server:

```sh
docker compose build
docker save inventory-scheduler:1.0 | gzip > scheduler-image.tar.gz
```

On the server:

```sh
docker load < scheduler-image.tar.gz
docker compose --profile tls up -d   # no --build
```

## If something fails

| Symptom | Cause / fix |
| --- | --- |
| Container restarts, log says `preflight ERROR` | Fix the named `.env` key, then `docker compose up -d` |
| Google says `redirect_uri_mismatch` | The URI in step 2 doesn't match `NEXTAUTH_URL` exactly |
| Google sign-in says "No account for this email" | Sign-up is off or no company domain is set (Settings → Security), so an admin must add the person first |
| Google sign-in says the address isn't allowed | It's outside the company domains in Settings → Security |
| Calendar sync says "Reconnect" | The person signed in with Google before the calendar permission existed. Profile → Reconnect Google Calendar |
| Calendar sync fails for everyone | Google Calendar API isn't enabled, or the `calendar.app.created` scope is missing from the consent screen (step 2) |
| No emails arrive | Settings → Email → Send test email shows the exact error. Gmail needs an app password, not the normal one |
| `db push` error about data loss | A schema change would delete data. The container refuses to start on purpose. Back up and ask the developer |
| Caddy can't get a certificate | DNS isn't pointing here yet, or ports 80/443 are blocked |
| Sign-in says "Too many sign-in attempts" | Wait 5–15 minutes. The limit is per IP and per account |

## What changes on the database

Starting this version adds three tables (activity log, in-app notifications, reset links) and a
few columns with defaults (gear condition, email preferences, the person's calendar id). Nothing
is dropped or renamed, so the container's `db push` applies it on its own. On first boot the
team "Prave & Pave" (if present) is renamed to "Pratham", the Admin and Guest groups are
created, and anyone without a team is placed in Admin (admins) or Guest (everyone else).
