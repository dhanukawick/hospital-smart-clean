# Schema parity notes

TypeScript Zod contracts in this package are the frontend source of truth.

Mirror these field names / enums in `apps/api/app/schemas.py` (Pydantic):

| Zod | PostgreSQL | Notes |
| --- | --- | --- |
| `AnomalyEnum` | `anomaly_type` | liquid_spill, debris, blood_spill, ... |
| `RiskLevelEnum` | `risk_level` | CRITICAL, HIGH, STANDARD, LOW |
| `TaskStatusEnum` | `task_status` | OPEN … CANCELLED |
| `Zone.tenantId` | `zones.tenant_id` | API serializes camelCase for web |
| `TaskCreate` | `POST /tasks` body | zoneId + anomalyDetected required |

Do not invent new anomaly labels without updating SQL enum + Zod + Pydantic together.
