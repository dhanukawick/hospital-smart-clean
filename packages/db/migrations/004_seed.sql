-- 004_seed.sql
-- Demo hospital data applied on first Postgres init (docker-entrypoint-initdb.d).
-- Idempotent seed via fixed UUIDs.

INSERT INTO tenants (id, name, corporate_domain, logo_url, primary_color)
VALUES (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'Demo Regional Medical Center',
  'demo-hospital.com',
  NULL,
  '#0B6E4F'
)
ON CONFLICT (corporate_domain) DO NOTHING;

INSERT INTO tenant_policies (
  id,
  tenant_id,
  critical_risk_sla_minutes,
  high_risk_sla_minutes,
  require_visual_proof_after
)
VALUES (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  10,
  25,
  TRUE
)
ON CONFLICT (tenant_id) DO NOTHING;

INSERT INTO users (id, tenant_id, email, full_name, role, is_active) VALUES
  (
    '11111111-1111-1111-1111-111111111111',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'nurse@demo-hospital.com',
    'Alex Rivera',
    'staff',
    TRUE
  ),
  (
    '22222222-2222-2222-2222-222222222222',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'cleaner@demo-hospital.com',
    'Jordan Lee',
    'cleaner',
    TRUE
  ),
  (
    '33333333-3333-3333-3333-333333333333',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'admin@demo-hospital.com',
    'Sam Patel',
    'admin',
    TRUE
  )
ON CONFLICT (tenant_id, email) DO NOTHING;

INSERT INTO zones (
  id, tenant_id, building_name, floor_level, room_identifier, risk_level, qr_asset_code
) VALUES
  (
    'c1111111-1111-1111-1111-111111111111',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'Main Tower',
    '1',
    'ER-Trauma-01',
    'CRITICAL',
    'QR-ER-01'
  ),
  (
    'c2222222-2222-2222-2222-222222222222',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'Main Tower',
    '3',
    'ICU-Bay-04',
    'CRITICAL',
    'QR-ICU-04'
  ),
  (
    'c3333333-3333-3333-3333-333333333333',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'East Wing',
    '2',
    'MedSurg-214',
    'HIGH',
    'QR-MS-214'
  ),
  (
    'c4444444-4444-4444-4444-444444444444',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'East Wing',
    '1',
    'Lobby-Restroom-A',
    'STANDARD',
    'QR-LOBBY-A'
  )
ON CONFLICT (tenant_id, qr_asset_code) DO NOTHING;
