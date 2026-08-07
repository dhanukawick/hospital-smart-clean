# Smart Hospital EVS SaaS — Project Ledger

## System Architecture Specs
- **Monorepo Engine:** pnpm + Turborepo
- **Frontend App:** Next.js 16 (React 19) -> Targeted for Vercel
- **Backend App:** FastAPI (Python 3.12) -> Targeted for Railway
- **Data Layers:** Serverless Neon PostgreSQL (RLS Enforced via `app.current_tenant_id`)
- **Asset Storage:** Cloudflare R2 via async `aioboto3` Presigned URLs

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
  - [ ] Production hosting (Vercel + Railway).

## Indexed runtime surface
| Layer | Location |
| --- | --- |
| Neon + RLS + seed + analytics | `packages/db/migrations/*`, `pnpm db:migrate` / `pnpm db:seed` |
| FastAPI tasks / queue / R2 | `apps/api/app/routers/tasks.py`, `apps/api/app/services/r2.py` |
| FastAPI admin analytics | `apps/api/app/routers/admin.py` |
| Staff scan | `apps/web/app/scan/[qrCode]` |
| Cleaner queue | `apps/web/app/cleaner/queue` |
| Mock/ONNX CV (frozen) | `apps/web/lib/cv/*`, future model `public/models/yolov11-nano.onnx` |
| Dataset backlog | `DATASET_PLAN.txt` |
| Shared contracts | `packages/shared` |
