-- 005_analytics_views.sql
-- Sprint 3: tenant-scoped analytics helpers (MTTR + daily SLA compliance).
-- Views use security_invoker so underlying table RLS (app.current_tenant_id) is honored.

-- SLA minutes by zone risk (CRITICAL/HIGH from tenant_policies; STANDARD/LOW derived).
CREATE OR REPLACE VIEW v_task_sla_minutes
WITH (security_invoker = true)
AS
SELECT
  t.id AS task_id,
  t.tenant_id,
  t.zone_id,
  z.risk_level,
  t.status,
  t.created_at,
  t.completed_at,
  t.resolution_time_seconds,
  CASE z.risk_level
    WHEN 'CRITICAL' THEN COALESCE(p.critical_risk_sla_minutes, 10)
    WHEN 'HIGH' THEN COALESCE(p.high_risk_sla_minutes, 25)
    WHEN 'STANDARD' THEN COALESCE(p.high_risk_sla_minutes, 25) * 2
    WHEN 'LOW' THEN COALESCE(p.high_risk_sla_minutes, 25) * 4
  END AS sla_minutes
FROM tasks t
JOIN zones z ON z.id = t.zone_id AND z.tenant_id = t.tenant_id
LEFT JOIN tenant_policies p ON p.tenant_id = t.tenant_id;

COMMENT ON VIEW v_task_sla_minutes IS
  'Per-task SLA minutes by risk level; RLS via security_invoker on base tables.';

-- Mean Time to Resolution by risk level (completed tasks only).
CREATE OR REPLACE VIEW v_mttr_by_risk
WITH (security_invoker = true)
AS
SELECT
  s.tenant_id,
  s.risk_level,
  COUNT(*)::bigint AS completed_count,
  ROUND(AVG(s.resolution_time_seconds)::numeric, 2) AS mttr_seconds,
  ROUND((AVG(s.resolution_time_seconds) / 60.0)::numeric, 2) AS mttr_minutes
FROM v_task_sla_minutes s
WHERE s.status = 'COMPLETED'
  AND s.completed_at IS NOT NULL
  AND s.resolution_time_seconds IS NOT NULL
GROUP BY s.tenant_id, s.risk_level;

COMMENT ON VIEW v_mttr_by_risk IS
  'Average resolution time (MTTR) for completed tasks, grouped by risk_level.';

-- Daily compliance: % of tasks completed within SLA for a calendar day (UTC).
CREATE OR REPLACE VIEW v_daily_compliance
WITH (security_invoker = true)
AS
SELECT
  s.tenant_id,
  (s.completed_at AT TIME ZONE 'UTC')::date AS compliance_date,
  COUNT(*)::bigint AS completed_count,
  COUNT(*) FILTER (
    WHERE s.resolution_time_seconds IS NOT NULL
      AND s.resolution_time_seconds <= (s.sla_minutes * 60)
  )::bigint AS within_sla_count,
  ROUND(
    (
      100.0 * COUNT(*) FILTER (
        WHERE s.resolution_time_seconds IS NOT NULL
          AND s.resolution_time_seconds <= (s.sla_minutes * 60)
      ) / NULLIF(COUNT(*), 0)
    )::numeric,
    2
  ) AS compliance_score_pct
FROM v_task_sla_minutes s
WHERE s.status = 'COMPLETED'
  AND s.completed_at IS NOT NULL
GROUP BY s.tenant_id, (s.completed_at AT TIME ZONE 'UTC')::date;

COMMENT ON VIEW v_daily_compliance IS
  'Daily SLA compliance percentage for completed tasks (UTC day buckets).';

-- Convenience function: overview payload for the active RLS tenant session.
CREATE OR REPLACE FUNCTION fn_admin_analytics_overview()
RETURNS TABLE (
  risk_level risk_level,
  completed_count bigint,
  mttr_seconds numeric,
  mttr_minutes numeric,
  today_completed_count bigint,
  today_within_sla_count bigint,
  today_compliance_score_pct numeric
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH mttr AS (
    SELECT * FROM v_mttr_by_risk
  ),
  today AS (
    SELECT *
    FROM v_daily_compliance
    WHERE compliance_date = (NOW() AT TIME ZONE 'UTC')::date
  )
  SELECT
    m.risk_level,
    m.completed_count,
    m.mttr_seconds,
    m.mttr_minutes,
    COALESCE(t.completed_count, 0)::bigint AS today_completed_count,
    COALESCE(t.within_sla_count, 0)::bigint AS today_within_sla_count,
    t.compliance_score_pct AS today_compliance_score_pct
  FROM mttr m
  LEFT JOIN today t ON t.tenant_id = m.tenant_id
  ORDER BY
    CASE m.risk_level::text
      WHEN 'CRITICAL' THEN 1
      WHEN 'HIGH' THEN 2
      WHEN 'STANDARD' THEN 3
      WHEN 'LOW' THEN 4
      ELSE 9
    END;
$$;

COMMENT ON FUNCTION fn_admin_analytics_overview() IS
  'Admin analytics snapshot for the current app.current_tenant_id session (SECURITY INVOKER).';
