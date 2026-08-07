"""
Tenant RLS activation.

Increment 1 applies `SET LOCAL app.current_tenant_id` inside
`app.auth.workos.get_auth_context` after domain→tenant resolution.

Keep this module as the documented home for any future ASGI middleware
that needs to enforce tenant context outside FastAPI Depends.
"""

TENANT_GUC = "app.current_tenant_id"


def tenant_set_local_sql() -> str:
    return "SELECT set_config(:guc, :tid, true)"
