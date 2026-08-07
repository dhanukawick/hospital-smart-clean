"use client";

import { useCallback, useEffect, useState } from "react";
import type { AdminAnalyticsOverview } from "@evs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { exportAdminPdf, fetchAdminOverview, isAdminToken, tokenFor } from "@/lib/api";
import { cn } from "@/lib/utils";

type HotZone = AdminAnalyticsOverview["hotZones"][number];
type RiskLevel = HotZone["riskLevel"];

function formatMttr(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

function riskBadge(risk: RiskLevel) {
  switch (risk) {
    case "CRITICAL":
      return "bg-hospital-critical/15 text-hospital-critical";
    case "HIGH":
      return "bg-hospital-warn/15 text-hospital-warn";
    case "STANDARD":
      return "bg-amber-100 text-amber-800";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

function riskLabel(risk: RiskLevel) {
  if (risk === "CRITICAL") return "CRITICAL (ER/ICU)";
  if (risk === "STANDARD") return "MEDIUM";
  return risk;
}

export function AdminDashboardClient() {
  const [authorized, setAuthorized] = useState(() => isAdminToken(tokenFor("admin")));
  const [data, setData] = useState<AdminAnalyticsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await fetchAdminOverview();
      setData(overview);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to load analytics";
      if (msg === "FORBIDDEN") {
        setAuthorized(false);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authorized !== true) return;
    void Promise.resolve().then(() => load());
    const id = setInterval(() => void load(), 20000);
    return () => clearInterval(id);
  }, [authorized, load]);

  const onExport = async () => {
    setExporting(true);
    setExportNote("Preparing compliance report…");
    try {
      const result = await exportAdminPdf();
      setExportNote(
        result.status === "not_implemented"
          ? "Report pipeline ready — PDF compiler lands next. Preview analytics loaded."
          : "Export complete."
      );
    } catch (e) {
      setExportNote(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  if (authorized === false) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-6 py-16">
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-hospital-critical">
          403 Unauthorized
        </p>
        <h1 className="mt-3 font-display text-4xl text-hospital-ink">Admin access required</h1>
        <p className="mt-3 max-w-xl text-hospital-muted">
          This dashboard is limited to hospital directors and compliance auditors. Sign in with an
          administrator token (for local simulation:{" "}
          <code className="rounded bg-black/5 px-1.5 py-0.5 text-sm">
            mock:admin@demo-hospital.com
          </code>
          ).
        </p>
      </main>
    );
  }

  if (loading && !data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-6xl items-center px-6">
        <p className="text-hospital-muted">Loading executive analytics…</p>
      </main>
    );
  }

  const compliance = data?.todayCompliance.complianceScorePct;
  const complianceDisplay =
    compliance == null ? "—" : `${Math.round(compliance)}%`;

  return (
    <main className="min-h-dvh bg-[radial-gradient(120%_80%_at_0%_0%,#d7ebe2_0%,transparent_50%),#F3F7F5]">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <header className="mb-8 flex flex-col gap-4 border-b border-black/5 pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-hospital-accent">
              Hospital EVS · Governance
            </p>
            <h1 className="mt-2 font-display text-4xl text-hospital-ink md:text-5xl">
              Compliance dashboard
            </h1>
            <p className="mt-2 text-sm text-hospital-muted">
              Real-time SLA posture · MTTR by clinical risk · facility load
            </p>
          </div>
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            <Button
              size="lg"
              className="min-h-14 px-7 text-base shadow-md"
              disabled={exporting}
              onClick={() => void onExport()}
            >
              {exporting ? "Preparing report…" : "Export PDF Audit Report"}
            </Button>
            {exportNote && (
              <p className="max-w-xs text-right text-xs text-hospital-muted">{exportNote}</p>
            )}
          </div>
        </header>

        {error && (
          <div className="mb-6 rounded-2xl bg-hospital-critical/10 px-4 py-3 text-sm text-hospital-critical">
            {error}
          </div>
        )}

        <section className="mb-8 grid gap-4 md:grid-cols-3">
          <Card className="md:col-span-1">
            <CardHeader>
              <CardTitle>Daily compliance score</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-display text-6xl leading-none tracking-tight text-hospital-ink">
                {complianceDisplay}
              </p>
              <p className="mt-3 text-sm text-hospital-muted">
                Tasks meeting SLA guidelines
              </p>
              <p className="mt-1 text-xs text-hospital-muted">
                {data?.todayCompliance.withinSlaCount ?? 0} /{" "}
                {data?.todayCompliance.completedCount ?? 0} completed today
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Mean time to resolution</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="font-display text-3xl text-hospital-ink">
                {formatMttr(data?.overallMttrSeconds)}
              </p>
              <ul className="space-y-1.5 text-sm">
                {(data?.mttrByRisk ?? []).map((row) => (
                  <li
                    key={row.riskLevel}
                    className="flex items-center justify-between gap-3 border-t border-black/5 pt-1.5"
                  >
                    <span className="text-hospital-muted">{riskLabel(row.riskLevel)}</span>
                    <span className="font-semibold tabular-nums text-hospital-ink">
                      {formatMttr(row.mttrSeconds)}
                    </span>
                  </li>
                ))}
                {(data?.mttrByRisk.length ?? 0) === 0 && (
                  <li className="text-hospital-muted">No completed tasks yet</li>
                )}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Active facility load</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-display text-6xl leading-none text-hospital-ink">
                {data?.activeTaskCount ?? 0}
              </p>
              <p className="mt-3 text-sm text-hospital-muted">
                Pending or in-progress across the tenant
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-hospital-bg px-3 py-2">
                  <dt className="text-xs text-hospital-muted">Pending</dt>
                  <dd className="text-lg font-semibold">{data?.pendingCount ?? 0}</dd>
                </div>
                <div className="rounded-xl bg-hospital-bg px-3 py-2">
                  <dt className="text-xs text-hospital-muted">In progress</dt>
                  <dd className="text-lg font-semibold">{data?.inProgressCount ?? 0}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </section>

        <section>
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl text-hospital-ink">Live compliance grid</h2>
              <p className="text-sm text-hospital-muted">
                Zones sorted by outstanding issues · pulsing rows need attention
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              Refresh
            </Button>
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-hospital-bg/80 text-xs uppercase tracking-wide text-hospital-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Room</th>
                    <th className="px-4 py-3 font-semibold">Building / Floor</th>
                    <th className="px-4 py-3 font-semibold">Risk</th>
                    <th className="px-4 py-3 font-semibold">Open issues</th>
                    <th className="px-4 py-3 font-semibold">Top anomaly</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.hotZones ?? []).map((zone: HotZone) => {
                    const hot = zone.openTaskCount > 0;
                    return (
                      <tr
                        key={zone.zoneId}
                        className={cn(
                          "border-t border-black/5",
                          hot && "animate-pulse bg-hospital-critical/[0.06]"
                        )}
                      >
                        <td className="px-4 py-3.5 font-semibold text-hospital-ink">
                          {zone.roomIdentifier}
                        </td>
                        <td className="px-4 py-3.5 text-hospital-muted">
                          {zone.buildingName} · Fl {zone.floorLevel}
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={cn(
                              "rounded-md px-2 py-1 text-xs font-bold",
                              riskBadge(zone.riskLevel)
                            )}
                          >
                            {zone.riskLevel}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums">
                          <span
                            className={cn(
                              "font-semibold",
                              hot ? "text-hospital-critical" : "text-hospital-ink"
                            )}
                          >
                            {zone.openTaskCount}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 capitalize text-hospital-muted">
                          {zone.topAnomaly?.replaceAll("_", " ") ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </section>
      </div>
    </main>
  );
}
