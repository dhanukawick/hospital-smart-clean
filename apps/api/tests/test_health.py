"""
Smoke tests that do not require a live Postgres/Redis/R2 connection.
"""

from fastapi.testclient import TestClient

from app.auth.workos import parse_mock_bearer
from app.main import app


def test_openapi_available():
    client = TestClient(app)
    res = client.get("/openapi.json")
    assert res.status_code == 200
    body = res.json()
    assert "paths" in body
    assert "/health" in body["paths"]
    assert "/zones/by-qr/{code}" in body["paths"]
    assert "/tasks" in body["paths"]
    assert "/tasks/presigned-url" in body["paths"]
    assert "/tasks/queue" in body["paths"]
    assert "/tasks/{task_id}/accept" in body["paths"]
    assert "/tasks/{task_id}/complete" in body["paths"]
    assert "/admin/analytics/overview" in body["paths"]
    assert "/admin/analytics/export-pdf" in body["paths"]


def test_parse_mock_bearer():
    assert parse_mock_bearer("mock:nurse@demo-hospital.com") == "nurse@demo-hospital.com"


def test_zones_requires_auth():
    client = TestClient(app)
    res = client.get("/zones/by-qr/QR-ER-01")
    assert res.status_code == 401


def test_presigned_url_requires_auth():
    client = TestClient(app)
    res = client.get("/tasks/presigned-url")
    assert res.status_code == 401


def test_queue_requires_auth():
    client = TestClient(app)
    res = client.get("/tasks/queue")
    assert res.status_code == 401


def test_admin_analytics_requires_auth():
    client = TestClient(app)
    res = client.get("/admin/analytics/overview")
    assert res.status_code == 401
