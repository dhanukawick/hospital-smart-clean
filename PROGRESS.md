# Smart Hospital EVS SaaS — Project Ledger

## System Architecture Specs
- **Monorepo Engine:** pnpm + Turborepo
- **Frontend App:** Next.js 16 (React 19) → **Vercel** (`apps/web`)
- **Backend App:** FastAPI (Python 3.12) → **Railway** via Docker (`apps/api/Dockerfile`)
- **Data Layers:** Serverless Neon PostgreSQL (RLS via `app.current_tenant_id`)
- **Asset Storage:** Cloudflare R2 via async `aioboto3` (API proxy upload by default)

## Current State Lifecycle
- [x] **Sprint 0 (Scaffold):** Unified monorepo structure, Git-ready baseline configurations.
- [x] **Sprint 1 (E2E Core Pipeline):**
  - Live Neon PostgreSQL migration and automated database role/zone seeding.
  - Active Cloudflare R2 photo pipeline (API proxy → R2 by default; optional direct browser PUT).
  - Mobile web staff scanning route `/scan/[qrCode]` with native video drivers + mock CV swap-in (`lib/cv/detector.ts`).
  - Mobile web cleaner prioritization dashboard `/cleaner/queue` with accept → dwell timer → after-photo complete.
- [x] **Sprint 2 (AI Core Optimization) — FROZEN / ready for asset injection:**
  - Simulation mode is the supported path until dataset collection resumes (`DATASET_PLAN.txt`).
  - [x] **Phase A:** Canvas overlay + bbox renderer + scanning ring + mock box simulator (`lib/cv/renderer.ts`).
  - [x] **Phase B:** ONNX Runtime Web loader + letterbox preprocess + YOLO postprocess with mock fallback when `public/models/yolov11-nano.onnx` is absent.
  - [ ] **Phase C (deferred):** Drop trained weights + tune class map / thresholds — tracked in `DATASET_PLAN.txt`.
- [ ] **Sprint 3 (Governance, Dashboards, and PDF Auditing) — OPEN:**
  - [x] Analytics SQL views: MTTR by risk + daily SLA compliance (`005_analytics_views.sql`).
  - [x] Admin API scaffold: `GET /admin/analytics/overview`, `GET /admin/analytics/export-pdf` (placeholder).
  - [x] Admin dashboard UI (`/admin/dashboard`) — KPIs, hot-zone grid, PDF export action.
  - [ ] Signed PDF compliance report compiler.
  - [x] Production hosting blueprints (Dockerfile, CORS `ALLOWED_ORIGINS`, `NEXT_PUBLIC_API_URL`, env ledger in `README.md`).
  - [x] Production hosting go-live (Vercel web + Railway API wired).
  - [x] Interim security shields: alpha PIN gate (`INTERNAL_ACCESS_PIN`), 1KB–1.5MB upload cap, 3 uploads/60s IP rate limit.

## Production env handoff checklist (teammate copy-paste)

### Railway — `apps/api`
- [ ] `DATABASE_URL` — Neon `postgresql+asyncpg://…?ssl=require`
- [ ] `DATABASE_URL_SYNC` — Neon `postgresql://…?sslmode=require`
- [ ] `ALLOWED_ORIGINS` — live Vercel origin(s), comma-separated
- [ ] `AUTH_MODE=mock`
- [ ] `USE_MOCK_R2=false`
- [ ] `R2_BROWSER_DIRECT_UPLOAD=false`
- [ ] `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`
- [ ] `R2_BUCKET_NAME` / `R2_ENDPOINT` (+ optional `R2_PUBLIC_BASE_URL`)
- [ ] Optional: `REDIS_URL`
- [ ] Deploy from root directory `apps/api` (Dockerfile + `railway.toml`)
- [ ] Verify `GET /health`

### Vercel — `apps/web`
- [ ] `NEXT_PUBLIC_API_URL` — Railway HTTPS origin, no trailing slash
- [ ] `NEXT_PUBLIC_DEV_AUTH_TOKEN=mock:nurse@demo-hospital.com`
- [ ] `NEXT_PUBLIC_CLEANER_AUTH_TOKEN=mock:cleaner@demo-hospital.com`
- [ ] `NEXT_PUBLIC_ADMIN_AUTH_TOKEN=mock:admin@demo-hospital.com`
- [ ] Redeploy after any `NEXT_PUBLIC_*` change

### Post-wire validation
- [ ] Update Railway `ALLOWED_ORIGINS` once Vercel URL is known; redeploy API
- [ ] Neon migrated + seeded for production
- [ ] Staff / cleaner / admin flows smoke-tested on live URLs

Full narrative + examples: see **Environment handoff ledger** in `README.md`.

## Indexed runtime surface
| Layer | Location |
| --- | --- |
| Neon + RLS + seed + analytics | `packages/db/migrations/*`, `pnpm db:migrate` / `pnpm db:seed` |
| FastAPI tasks / queue / R2 | `apps/api/app/routers/tasks.py`, `apps/api/app/services/r2.py` |
| FastAPI admin analytics | `apps/api/app/routers/admin.py` |
| FastAPI production image | `apps/api/Dockerfile`, `apps/api/railway.toml` |
| CORS allow-list | `ALLOWED_ORIGINS` → `apps/api/app/core/config.py` |
| Staff scan | `apps/web/app/scan/[qrCode]` |
| Cleaner queue | `apps/web/app/cleaner/queue` |
| Admin dashboard | `apps/web/app/admin/dashboard` |
| Web → API base URL | `NEXT_PUBLIC_API_URL` → `apps/web/lib/api.ts` |
| Mock/ONNX CV (frozen) | `apps/web/lib/cv/*`, future model `public/models/yolov11-nano.onnx` |
| Dataset backlog | `DATASET_PLAN.txt` |
| Shared contracts | `packages/shared` |
