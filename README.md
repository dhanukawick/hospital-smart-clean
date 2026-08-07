# Smart Hospital EVS

Multi-tenant Environmental Services (EVS) SaaS monorepo — Increment 1 scaffold.

## Stack

| Layer | Choice |
| --- | --- |
| Monorepo | pnpm + Turborepo |
| Web | Next.js 16 (App Router) — staff QR scanner |
| API | FastAPI (Python 3.12) |
| DB | PostgreSQL 16 + Row-Level Security |
| Cache | Redis 7 |
| Auth | WorkOS (mock bearer in local/dev) |
| Objects | Cloudflare R2 (mock presigns locally) |

## Quick start (Neon cloud Postgres — no Docker required)

```bash
# 1. Env — set Neon URLs in root .env (and apps/api/.env)
cp .env.example .env
# DATABASE_URL=postgresql+asyncpg://...@...neon.tech/neondb?ssl=require
# DATABASE_URL_SYNC=postgresql://...@...neon.tech/neondb?sslmode=require

# 2. Install JS workspace
pnpm install

# 3. Apply schema + RLS + seed to Neon (uses apps/api Python venv)
cd apps/api
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cd ../..
pnpm db:migrate
pnpm db:seed

# 4. API (terminal A) — reads apps/api/.env
cd apps/api
uvicorn app.main:app --reload --port 8000

# 5. Web (terminal B)
pnpm --filter @evs/web dev
```

Open the demo scanner: [http://localhost:3000/scan/QR-ER-01](http://localhost:3000/scan/QR-ER-01)

The web app sends `Authorization: Bearer mock:nurse@demo-hospital.com` via `NEXT_PUBLIC_DEV_AUTH_TOKEN`.

### Verify API against Neon

```bash
curl -s http://localhost:8000/zones/by-qr/QR-ER-01 ^
  -H "Authorization: Bearer mock:nurse@demo-hospital.com"
```

Expect JSON for `ER-Trauma-01` / `CRITICAL`.

## Cloudflare R2 visual proofs

Staff scanner flow:

1. `GET /tasks/presigned-url` → tenant-scoped UUID object key  
2. Browser `PUT` image to `PUT /tasks/r2-upload/{objectKey}` (API streams into R2)  
3. `POST /tasks` with `beforeMediaFileUrl` + `beforeMediaObjectKey`

Default `R2_BROWSER_DIRECT_UPLOAD=false` uses the API proxy so you do **not** need R2 bucket CORS for local testing. Direct browser→R2 (`true`) requires CORS on the bucket for your web origin.

Optional: set `R2_PUBLIC_BASE_URL` to a public bucket / custom domain so `fileUrl` is browser-readable.

## Workspace layout

```text
apps/web          Next.js staff scanner
apps/api          FastAPI
packages/db       SQL migrations + seed
packages/shared   Zod / TS contracts
```

## Increment 1 scope

- Monorepo + CI + Docker Compose
- Schema + RLS (`app.current_tenant_id`)
- WorkOS-style mock bearer → tenant resolution
- Staff `/scan/[qrCode]` with camera + manual confirm
- Mock CV detector with ONNX swap-in anchors (Sprint 2)
