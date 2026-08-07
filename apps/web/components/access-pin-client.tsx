"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "evs_access_granted";

type Props = {
  nextPath: string;
};

export function AccessPinClient({ nextPath }: Props) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error || "Incorrect PIN");
        return;
      }
      try {
        localStorage.setItem(STORAGE_KEY, "true");
      } catch {
        /* private mode — cookie alone is enough */
      }
      router.replace(nextPath);
      router.refresh();
    } catch {
      setError("Could not verify PIN — try again");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-hospital-accent">
        Restricted alpha
      </p>
      <h1 className="mt-3 font-display text-3xl text-hospital-ink">
        Enter Hospital Node Access PIN to proceed.
      </h1>
      <p className="mt-2 text-sm text-hospital-muted">
        Interim shield until enterprise SSO is live. Contact your EVS director for the PIN.
      </p>

      <form onSubmit={(e) => void onSubmit(e)} className="mt-8 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-hospital-ink">Access PIN</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-base outline-none ring-hospital-accent focus:ring-2"
            placeholder="••••••••"
            required
          />
        </label>
        {error && (
          <p className="text-sm text-hospital-critical" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={submitting || !pin.trim()}>
          {submitting ? "Verifying…" : "Unlock node"}
        </Button>
      </form>
    </main>
  );
}
