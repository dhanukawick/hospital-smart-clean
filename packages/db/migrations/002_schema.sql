-- 002_schema.sql
-- Core multi-tenant EVS schema

CREATE TYPE risk_level AS ENUM ('CRITICAL', 'HIGH', 'STANDARD', 'LOW');
CREATE TYPE user_role AS ENUM ('staff', 'cleaner', 'admin', 'auditor');
CREATE TYPE task_status AS ENUM (
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'AWAITING_DWELL',
  'COMPLETED',
  'CANCELLED'
);
CREATE TYPE media_type AS ENUM ('BEFORE', 'AFTER');
CREATE TYPE anomaly_type AS ENUM (
  'liquid_spill',
  'debris',
  'blood_spill',
  'biohazard',
  'overflowing_trash',
  'other'
);

CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  corporate_domain TEXT NOT NULL UNIQUE,
  logo_url TEXT,
  primary_color TEXT DEFAULT '#0B6E4F',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  critical_risk_sla_minutes INTEGER NOT NULL DEFAULT 15,
  high_risk_sla_minutes INTEGER NOT NULL DEFAULT 30,
  require_visual_proof_after BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id)
);

CREATE TABLE zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  building_name TEXT NOT NULL,
  floor_level TEXT NOT NULL,
  room_identifier TEXT NOT NULL,
  risk_level risk_level NOT NULL DEFAULT 'STANDARD',
  qr_asset_code TEXT NOT NULL,
  baseline_photo_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, qr_asset_code)
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'staff',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, email)
);

CREATE TABLE tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES zones(id) ON DELETE RESTRICT,
  reported_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status task_status NOT NULL DEFAULT 'OPEN',
  anomaly_detected anomaly_type,
  ai_confidence_score NUMERIC(5, 4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  dwell_time_seconds INTEGER,
  resolution_time_seconds INTEGER
);

CREATE TABLE task_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  media_type media_type NOT NULL,
  file_url TEXT NOT NULL,
  captured_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_zones_tenant_qr ON zones (tenant_id, qr_asset_code);
CREATE INDEX idx_zones_tenant_risk ON zones (tenant_id, risk_level);
CREATE INDEX idx_users_tenant_email ON users (tenant_id, email);
CREATE INDEX idx_tasks_tenant_status ON tasks (tenant_id, status);
CREATE INDEX idx_tasks_tenant_zone ON tasks (tenant_id, zone_id);
CREATE INDEX idx_task_media_task ON task_media (task_id);
CREATE INDEX idx_tenants_domain ON tenants (corporate_domain);
