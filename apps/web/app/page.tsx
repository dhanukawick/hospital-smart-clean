import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5 py-10">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-hospital-accent">
        Hospital EVS
      </p>
      <h1 className="font-display text-4xl leading-tight text-hospital-ink">
        Staff, cleaner & admin
      </h1>
      <p className="text-hospital-muted">
        Report disruptions, work the prioritized queue, or review compliance KPIs.
      </p>
      <Link
        href="/scan/QR-ER-01"
        className="inline-flex items-center justify-center rounded-xl bg-hospital-accent px-5 py-3 text-center text-base font-semibold text-white"
      >
        Staff scanner · QR-ER-01
      </Link>
      <Link
        href="/cleaner/queue"
        className="inline-flex min-h-14 items-center justify-center rounded-xl border border-black/10 bg-white px-5 py-3 text-center text-base font-semibold text-hospital-ink"
      >
        Cleaner task queue
      </Link>
      <Link
        href="/admin/dashboard"
        className="inline-flex min-h-14 items-center justify-center rounded-xl border border-black/10 bg-white px-5 py-3 text-center text-base font-semibold text-hospital-ink"
      >
        Admin compliance dashboard
      </Link>
    </main>
  );
}
