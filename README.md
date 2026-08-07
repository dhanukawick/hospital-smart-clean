# Smart Hospital EVS

Multi-tenant Environmental Services (EVS) SaaS monorepo.

**Repo:** [github.com/dhanukawick/hospital-smart-clean](https://github.com/dhanukawick/hospital-smart-clean.git)

## Stack

| Layer | Choice | Production target |
| --- | --- | --- |
| Monorepo | pnpm + Turborepo | — |
| Web | Next.js 16 (App Router) | **Vercel** (`apps/web`) |
| API | FastAPI (Python 3.12) + Docker | **Railway** (`apps/api`) |
| DB | Neon PostgreSQL + RLS | Neon |
| Objects | Cloudflare R2 (API proxy upload) | Cloudflare |
| Auth | WorkOS (mock bearer in local/dev) | mock + interim PIN until WorkOS wired |

## Live production

| Surface | URL |
| --- | --- |
| Web | https://hospital-smart-clean-web.vercel.app |
| API | https://hospital-smart-clean-production.up.railway.app |
| Staff scan | https://hospital-smart-clean-web.vercel.app/scan/QR-ER-01 |
| Cleaner queue | https://hospital-smart-clean-web.vercel.app/cleaner/queue |
| Admin dashboard | https://hospital-smart-clean-web.vercel.app/admin/dashboard |

Alpha routes require `INTERNAL_ACCESS_PIN` on Vercel. Project status / next sprint: see `PROGRESS.md`.

## Quick start (local)

```bash
# 1. Env
cp .env.example .env
# Fill Neon + R2 values (see Environment handoff ledger below)

# 2. Install JS workspace
pnpm install

# 3. API venv + schema
cd apps/api
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cd ../..
pnpm db:migrate
pnpm db:seed

# 4. API (terminal A)
cd apps/api
uvicorn app.main:app --reload --port 8000

# 5. Web (terminal B)
pnpm --filter @evs/web dev
```

| Surface | URL |
| --- | --- |
| Staff scanner | http://localhost:3000/scan/QR-ER-01 |
| Cleaner queue | http://localhost:3000/cleaner/queue |
| Admin dashboard | http://localhost:3000/admin/dashboard |

Mock bearer tokens (local):

- Staff: `mock:nurse@demo-hospital.com`
- Cleaner: `mock:cleaner@demo-hospital.com`
- Admin: `mock:admin@demo-hospital.com`

---

## Production deploy blueprints

### A. FastAPI → Railway (Docker)

1. In Railway: **New Project → Deploy from GitHub** → select this repo.
2. Set **Root Directory** to `apps/api` (uses `apps/api/Dockerfile` + `railway.toml`).
3. Paste all **Railway** variables from the ledger below.
4. After first deploy, copy the public HTTPS URL (e.g. `https://hospital-api-production.up.railway.app`).
5. Confirm health: `GET {RAILWAY_URL}/health`.

Local image smoke test:

```bash
cd apps/api
docker build -t hospital-evs-api .
docker run --rm -p 8000:8000 --env-file ../../.env -e PORT=8000 hospital-evs-api
```

### B. Next.js → Vercel

1. In Vercel: **Import** this GitHub repo.
2. Set **Root Directory** to `apps/web`.
3. Framework preset: Next.js. Install command can stay default; ensure the monorepo installs from repo root if prompted (`pnpm install` at root). Prefer configuring the Vercel project so the workspace root can resolve `@evs/shared` (set **Root Directory** to repo root and **Framework / Output** to `apps/web` if the UI allows, or use Vercel’s monorepo settings).
4. Paste all **Vercel** variables from the ledger below — especially `NEXT_PUBLIC_API_URL` = your Railway HTTPS origin (**no trailing slash**).
5. Redeploy after env changes (Next bakes `NEXT_PUBLIC_*` at build time).

### C. Wire CORS after both URLs exist

1. Set Railway `ALLOWED_ORIGINS` to your Vercel origin(s), e.g. `https://your-app.vercel.app`.
2. Redeploy the API service so CORS picks up the new value.
3. Open the Vercel site and confirm API calls succeed (no browser CORS errors).

---

## Environment handoff ledger

Copy-paste these into Railway and Vercel dashboards. Never commit real secrets.

### Railway (`apps/api`) — required

| Variable | Example / notes |
| --- | --- |
| `DATABASE_URL` | Neon pooled URL with `postgresql+asyncpg://…?ssl=require` |
| `DATABASE_URL_SYNC` | Neon sync URL with `postgresql://…?sslmode=require` (migrations / sync tools) |
| `ALLOWED_ORIGINS` | `https://YOUR-APP.vercel.app` (comma-separate preview domains if needed) |
| `AUTH_MODE` | `mock` until WorkOS is wired |
| `USE_MOCK_R2` | `false` |
| `R2_BROWSER_DIRECT_UPLOAD` | `false` (keep API proxy in production) |
| `R2_ACCOUNT_ID` | Cloudflare account id |
| `R2_ACCESS_KEY_ID` | R2 API token access key |
| `R2_SECRET_ACCESS_KEY` | R2 API token secret |
| `R2_BUCKET_NAME` | e.g. `hospital-evs-proofs` |
| `R2_ENDPOINT` | `https://ACCOUNT_ID.r2.cloudflarestorage.com` |
| `R2_PUBLIC_BASE_URL` | Optional public/custom domain for readable proof URLs |
| `REDIS_URL` | Optional; health may report redis degraded if unset |
| `PORT` | Set automatically by Railway — do not hardcode in the dashboard unless debugging |

### Vercel (`apps/web`) — required

| Variable | Example / notes |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://YOUR-API.up.railway.app` (no trailing slash) |
| `NEXT_PUBLIC_DEV_AUTH_TOKEN` | `mock:nurse@demo-hospital.com` (dev/demo only) |
| `NEXT_PUBLIC_CLEANER_AUTH_TOKEN` | `mock:cleaner@demo-hospital.com` |
| `NEXT_PUBLIC_ADMIN_AUTH_TOKEN` | `mock:admin@demo-hospital.com` |

### Shared ops checklist before launch

- [ ] Neon schema applied (`pnpm db:migrate` + `pnpm db:seed` against production Neon, or equivalent)
- [ ] Railway API `/health` returns OK
- [ ] `ALLOWED_ORIGINS` matches the live Vercel origin exactly (scheme + host, no path)
- [ ] Vercel build succeeds with `NEXT_PUBLIC_API_URL` pointing at Railway
- [ ] Staff scan → create task → cleaner queue → complete works end-to-end
- [ ] Admin `/admin/dashboard` loads KPIs for the admin mock token
- [ ] Rotate any secrets that were ever pasted into chat or committed by mistake

---

## Workspace layout

```text
apps/web          Next.js (Vercel)
apps/api          FastAPI + Dockerfile (Railway)
packages/db       SQL migrations + seed
packages/shared   Zod / TS contracts
```

## Cloudflare R2 visual proofs

1. `GET /tasks/presigned-url` → tenant-scoped object key  
2. Browser `PUT` to `PUT /tasks/r2-upload/{objectKey}` (API streams into R2)  
3. `POST /tasks` with `beforeMediaFileUrl` + `beforeMediaObjectKey`

Default `R2_BROWSER_DIRECT_UPLOAD=false` avoids needing R2 bucket CORS for the browser.
