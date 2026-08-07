-- 003_rls.sql
-- Row-Level Security: visibility limited to session GUC app.current_tenant_id

ALTER TABLE tenant_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_media ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (app role should not bypass)
ALTER TABLE tenant_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE zones FORCE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE task_media FORCE ROW LEVEL SECURITY;

-- Helper expression: current_setting('app.current_tenant_id', true) returns NULL when unset
-- Policies require an explicit UUID session setting set by the API via SET LOCAL

CREATE POLICY tenant_policies_isolation ON tenant_policies
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY zones_isolation ON zones
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY users_isolation ON users
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY tasks_isolation ON tasks
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY task_media_isolation ON task_media
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- Note: `tenants` itself is looked up by corporate_domain during auth BEFORE
-- tenant context is set; it intentionally has no RLS so domain→tenant resolution works.
-- After auth, all business tables are strictly tenant-scoped.
