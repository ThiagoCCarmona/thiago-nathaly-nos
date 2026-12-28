# Nós (`nos.tccodes.com.br`) — VPS Deployment Runbook

Deterministic deployment and operations guide for a Linux VPS running Docker, Docker Compose v2, and an existing Traefik reverse proxy.

> **Security invariant:** PostgreSQL runs strictly on the internal `nos_internal` Docker network (`internal: true`) with no published host ports. Only the `app` container joins the external Traefik network. Never commit `.env` or secrets to Git.

---

## 1. Prerequisites & DNS Verification

Verify tools, DNS propagation, and the existing Traefik network/certresolver before building:

```bash
# Confirm Docker Engine and Compose v2 (v2.24+) are available
docker --version
docker compose version

# Confirm DNS points to this VPS public IP
dig +short nos.tccodes.com.br

# Confirm the external Traefik Docker network exists (default expected name: "traefik")
docker network ls

# Optional: inspect Traefik CLI/static config to confirm entrypoint names ("web", "websecure")
# and the TLS certresolver name (default expected: "letsencrypt")
docker ps --filter "name=traefik" --format "table {{.Names}}\t{{.Networks}}\t{{.Ports}}"
```

If your Traefik network or certresolver uses different names, record them for `TRAEFIK_NETWORK` and `TRAEFIK_CERTRESOLVER` in `.env`.

If your Traefik `web` entrypoint already performs a global HTTP-to-HTTPS redirect, the per-router `nos-http` / `nos-https-redirect` labels in `docker-compose.yml` are redundant but harmless; remove them only if they conflict with an existing router name.

---

## 2. Generate `.env` and Cryptographic Secrets

Clone or enter the repository directory, copy `.env.example` to `.env`, and lock permissions:

```bash
cp .env.example .env
chmod 600 .env
```

Generate strong secrets (hex strings are URL-safe for `DATABASE_URL` and satisfy the ≥ 32-character production requirement):

```bash
PG_PASS="$(openssl rand -hex 32)"
SESSION_SEC="$(openssl rand -hex 32)"
ENC_KEY="$(openssl rand -hex 32)"
OT_THIAGO="$(openssl rand -hex 32)"
OT_NATHALY="$(openssl rand -hex 32)"

# Print generated values to populate .env (do not save output in Git or logs)
cat <<EOF
NODE_ENV=production
PORT=3000
APP_URL=https://nos.tccodes.com.br

POSTGRES_DB=nos
POSTGRES_USER=nos
POSTGRES_PASSWORD=${PG_PASS}
DATABASE_URL=postgresql://nos:${PG_PASS}@postgres:5432/nos

SESSION_SECRET=${SESSION_SEC}
ENCRYPTION_KEY=${ENC_KEY}

SEED_THIAGO_PASSWORD=REPLACE_WITH_THIAGO_INITIAL_PASSWORD
SEED_NATHALY_PASSWORD=REPLACE_WITH_NATHALY_INITIAL_PASSWORD

UPLOAD_DIR=/app/uploads

TRAEFIK_NETWORK=traefik
TRAEFIK_CERTRESOLVER=letsencrypt

OWNTRACKS_TOKEN_THIAGO=${OT_THIAGO}
OWNTRACKS_TOKEN_NATHALY=${OT_NATHALY}
EOF
```

Update `.env` with those values, replace `SEED_THIAGO_PASSWORD` and `SEED_NATHALY_PASSWORD` with strong initial passwords (≥ 8 characters each), and adjust `TRAEFIK_NETWORK` / `TRAEFIK_CERTRESOLVER` if step 1 showed different names.

Note: `docker-compose.yml` constructs `DATABASE_URL` for the `app` container from `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` pointing at host `postgres:5432`, so keeping `DATABASE_URL` aligned in `.env` prevents drift during local/manual CLI runs.

Next, build the production image and generate a Web Push VAPID key pair from the compiled CLI (no `tsx`, no database required):

```bash
docker compose build app
docker compose run --rm --no-deps app npm run generate-vapid
```

Copy the printed `VAPID_PUBLIC_KEY=...` and `VAPID_PRIVATE_KEY=...` lines into `.env`, and set `VAPID_SUBJECT=mailto:contato@nos.tccodes.com.br` (or your operator contact email).

Verify the rendered Compose configuration before starting services:

```bash
docker compose config > /dev/null && echo "Compose config valid"
```

---

## 3. External Credentials Checklist

Phase 0 boots and authenticates without external API keys, but `.env` reserves these variables for integrated features:

- **Google Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`)**
  - Create an API key in Google AI Studio or Google Cloud.
  - **Quota / billing note:** Real local restaurant and outing recommendations rely on **Google Search Grounding**. Ensure billing/quota for Search Grounding is enabled on the Gemini API project; otherwise grounded searches will hit free-tier limits or fail.
- **Google Calendar OAuth 2.0 (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`)**
  - In Google Cloud Console, enable the **Google Calendar API** and configure the OAuth consent screen (External/Testing with both couple accounts added as test users, or Internal/In Production).
  - Request strictly these scopes:
    - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
    - `https://www.googleapis.com/auth/calendar.freebusy`
    - `https://www.googleapis.com/auth/calendar.events`
  - Add the exact Authorized Redirect URI:
    - `https://nos.tccodes.com.br/api/calendar/google/callback`
  - Set `GOOGLE_REDIRECT_URI=https://nos.tccodes.com.br/api/calendar/google/callback` in `.env`.
- **Android PWAPK / TWA Digital Asset Links (`ANDROID_ASSETLINKS_JSON`, optional)**
  - Only required when wrapping the PWA as an Android Trusted Web Activity (e.g., Thiago's Galaxy S PWAPK).
  - Leave empty (`ANDROID_ASSETLINKS_JSON=`) otherwise (`/.well-known/assetlinks.json` returns `404` when unset).
  - When set, it **must be valid single-line JSON** (the API validates it with `JSON.parse` on boot):
    ```env
    ANDROID_ASSETLINKS_JSON=[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"br.com.tccodes.nos","sha256_cert_fingerprints":["AA:BB:..."]}}]
    ```

---

## 4. Build, Migrate, Seed, and Start

Start PostgreSQL and the `app` container, wait for healthchecks, apply Drizzle migrations, and idempotently seed the two couple accounts and `couple_settings` singleton (`id=1`):

```bash
docker compose up -d --build

# Check container health (wait until both postgres and app report "healthy")
docker compose ps

# Apply SQL migrations from /app/apps/api/drizzle
docker compose exec -T app npm run db:migrate

# Idempotently seed Thiago & Nathaly accounts and couple_settings (id=1)
docker compose exec -T app npm run db:seed
```

After seeding completes cleanly, you may clear `SEED_THIAGO_PASSWORD` and `SEED_NATHALY_PASSWORD` from `.env` (leave them empty; subsequent `db:seed` runs skip users that already exist).

---

## 5. Verification & Smoke Tests

Run every check after initial deployment and after updates:

```bash
# 1. Container status and healthcheck
docker compose ps

# 2. Public HTTPS health endpoint (must return HTTP 200 and {"status":"ok","db":"up",...})
curl -fsS -w "\nHTTP %{http_code}\n" https://nos.tccodes.com.br/api/health

# 3. Protected endpoint without session cookie (must return HTTP 401)
STATUS=$(curl -sS -o /dev/null -w "%{http_code}" https://nos.tccodes.com.br/api/auth/me)
test "$STATUS" -eq 401 && echo "OK: /api/auth/me returned 401" || (echo "FAIL: expected 401, got $STATUS" && exit 1)

# 4. PWA Web App Manifest (must return HTTP 200)
curl -fsS -o /dev/null -w "manifest.webmanifest HTTP %{http_code}\n" https://nos.tccodes.com.br/manifest.webmanifest

# 5. Public landing page returns HTTP 200 with Open Graph tags
curl -fsS https://nos.tccodes.com.br/ | grep -q 'property="og:title"' && echo "OK: og:title present"

# 6. Optional: Android Digital Asset Links (404 when unset, 200 when configured)
curl -sS -o /dev/null -w "assetlinks.json HTTP %{http_code}\n" https://nos.tccodes.com.br/.well-known/assetlinks.json

# 7. Inspect recent logs for errors
docker compose logs --tail=50 app
```

---

## 6. Day-2 Operations

### Server-Only Password Reset

Public registration and forgot-password routes intentionally do not exist. Reset passwords exclusively on the VPS via CLI (this also revokes all active sessions for that user):

```bash
docker compose exec -T app npm run reset-password -- --user thiago --password '<nova_senha_min_8_chars>'
# or
docker compose exec -T app npm run reset-password -- --user nathaly --password '<nova_senha_min_8_chars>'
```

Use single quotes so bash does not expand `$`, backticks, or `\`. To include a literal single quote inside a single-quoted password, escape it as `'\''` (for example, `'pass'\''word'`).

### Safe Updates

```bash
git pull --ff-only
docker compose build app
docker compose run --rm app npm run db:migrate
docker compose up -d app
curl -fsS https://nos.tccodes.com.br/api/health
```

### Backup (PostgreSQL + `/app/uploads`)

```bash
# Stored outside the repository checkout (if non-root, use a writable path such as "$HOME/nos-backups/$(date +%Y%m%d-%H%M%S)")
BACKUP_DIR="/var/backups/nos/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"

# Dump PostgreSQL (custom compressed format)
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "${BACKUP_DIR}/nos.dump"

# Archive the persistent uploads volume
docker compose run --rm --no-deps --user 0 --entrypoint tar \
  -v "${BACKUP_DIR}:/backup" \
  app czf /backup/uploads.tar.gz -C /app/uploads .
```

### Restore (PostgreSQL + `/app/uploads`)

```bash
BACKUP_DIR="/var/backups/nos/<TIMESTAMP>"

# Stop app traffic during restore
docker compose stop app

# Restore PostgreSQL database
cat "${BACKUP_DIR}/nos.dump" | docker compose exec -T postgres \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner'

# Restore persistent uploads volume and preserve node ownership
docker compose run --rm --no-deps --user 0 --entrypoint sh \
  -v "${BACKUP_DIR}:/backup:ro" \
  app -c "find /app/uploads -mindepth 1 -delete && tar xzf /backup/uploads.tar.gz -C /app/uploads && chown -R node:node /app/uploads"

# Start app and verify health
docker compose up -d app
curl -fsS https://nos.tccodes.com.br/api/health
```
