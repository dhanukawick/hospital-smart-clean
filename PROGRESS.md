# Smart Hospital EVS SaaS — Project Ledger

## System Architecture Specs
- **Monorepo Engine:** pnpm + Turborepo
- **Frontend App:** Next.js 16 (React 19) → **Vercel** (`apps/web`)
- **Backend App:** FastAPI (Python 3.12) → **Railway** via Docker (`apps/api/Dockerfile`)
- **Data Layers:** Serverless Neon PostgreSQL (RLS via `app.current_tenant_id`)
- **Asset Storage:** Cloudflare R2 via async `aioboto3` (API proxy upload by default)

## Live production URLs
| Surface | URL |
| --- | --- |
| Web (Vercel) | https://hospital-smart-clean-web.vercel.app |
| API (Railway) | https://hospital-smart-clean-production.up.railway.app |
| Staff scan | https://hospital-smart-clean-web.vercel.app/scan/QR-ER-01 |
| Cleaner queue | https://hospital-smart-clean-web.vercel.app/cleaner/queue |
| Admin dashboard | https://hospital-smart-clean-web.vercel.app/admin/dashboard |
| API health | https://hospital-smart-clean-production.up.railway.app/health |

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
- [x] **Sprint 3 (Governance, Dashboards, and Production) — COMPLETE (except PDF compiler):**
  - [x] Analytics SQL views: MTTR by risk + daily SLA compliance (`005_analytics_views.sql`).
  - [x] Admin API: `GET /admin/analytics/overview`, `GET /admin/analytics/export-pdf` (placeholder).
  - [x] Admin dashboard UI (`/admin/dashboard`) — KPIs, hot-zone grid, PDF export action.
  - [x] Production hosting blueprints + go-live (Vercel web + Railway API + Neon + R2).
  - [x] Interim security shields: alpha PIN (`INTERNAL_ACCESS_PIN`), 1KB–1.5MB upload cap, 3 uploads/60s IP rate limit.
  - [x] Production hardening: CORS `ALLOWED_ORIGINS`, R2 boto3 checksum `when_required`, upload header CORS fix, credential cleaning.
  - [x] Live smoke verified: staff scan → R2 upload → task create → admin KPIs.
  - [ ] Signed PDF compliance report compiler *(carried into Sprint 4)*.

## Production env handoff checklist

### Railway — `apps/api`
- [x] `DATABASE_URL` / `DATABASE_URL_SYNC` (Neon)
- [x] `ALLOWED_ORIGINS=https://hospital-smart-clean-web.vercel.app`
- [x] `AUTH_MODE=mock`
- [x] `USE_MOCK_R2=false` / `R2_BROWSER_DIRECT_UPLOAD=false`
- [x] `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET_NAME` / `R2_ENDPOINT`
- [x] Optional checksum envs (also baked into Dockerfile): `AWS_REQUEST_CHECKSUM_CALCULATION=when_required`, `AWS_RESPONSE_CHECKSUM_VALIDATION=when_required`
- [ ] Optional: `REDIS_URL` (health shows redis degraded until set)
- [x] Deploy root `apps/api` — `/health` postgres ok, R2 proxy mode

### Vercel — `apps/web`
- [x] `NEXT_PUBLIC_API_URL=https://hospital-smart-clean-production.up.railway.app`
- [x] Mock persona tokens (`NEXT_PUBLIC_*_AUTH_TOKEN`)
- [x] `INTERNAL_ACCESS_PIN` (server-only alpha gate)
- [x] Redeployed after env changes

### Post-wire validation
- [x] CORS wired to Vercel origin
- [x] Neon migrated + seeded
- [x] Staff / cleaner / admin + upload E2E smoke-tested on live URLs

## Recommended next focus — Sprint 4 (Auth, Audit PDF, Ops Hardening)

Priority order for the next sprint:

1. **Signed PDF compliance reports** — replace `export-pdf` placeholder with a real signed/audit PDF (facility SLA, MTTR by risk, open zones, timestamp, tenant seal).
2. **WorkOS enterprise auth** — replace mock bearer + interim PIN with real SSO/SAML; role claims for nurse / cleaner / admin / auditor; retire `INTERNAL_ACCESS_PIN` once live.
3. **Redis-backed rate limits** — move upload throttles off in-process memory so multi-replica Railway stays safe.
4. **Ops polish** — structured API error messages in the UI (no raw JSON), Redis optional health clarity, secret rotation checklist after any chat/paste exposure.
5. **Parallel track (when photos ready):** Sprint 2 **Phase C** — collect/label dataset per `DATASET_PLAN.txt`, train YOLOv11-nano, drop `apps/web/public/models/yolov11-nano.onnx`.

## Indexed runtime surface
| Layer | Location |
| --- | --- |
| Neon + RLS + seed + analytics | `packages/db/migrations/*`, `pnpm db:migrate` / `pnpm db:seed` |
| FastAPI tasks / queue / R2 | `apps/api/app/routers/tasks.py`, `apps/api/app/services/r2.py` |
| Upload shields | `apps/api/app/core/upload_limits.py`, `apps/api/app/core/rate_limit.py` |
| FastAPI admin analytics | `apps/api/app/routers/admin.py` |
| FastAPI production image | `apps/api/Dockerfile`, `apps/api/railway.toml` |
| CORS allow-list | `ALLOWED_ORIGINS` → `apps/api/app/core/config.py` |
| Alpha PIN gate | `apps/web/middleware.ts`, `apps/web/app/access`, `INTERNAL_ACCESS_PIN` |
| Staff scan | `apps/web/app/scan/[qrCode]` |
| Cleaner queue | `apps/web/app/cleaner/queue` |
| Admin dashboard | `apps/web/app/admin/dashboard` |
| Web → API base URL | `NEXT_PUBLIC_API_URL` → `apps/web/lib/api.ts` |
| Mock/ONNX CV (frozen) | `apps/web/lib/cv/*`, future model `public/models/yolov11-nano.onnx` |
| Dataset backlog | `DATASET_PLAN.txt` |
| Shared contracts | `packages/shared` |
