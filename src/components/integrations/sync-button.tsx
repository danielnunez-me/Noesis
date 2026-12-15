"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type SyncKind = "backfill" | "incremental" | "historical";

export function SyncButton({
  className,
  label = "Sync → mirrors (PAT)",
  kind = "backfill",
  since,
  resources,
}: {
  className?: string;
  label?: string;
  kind?: SyncKind;
  /** ISO start for historical (default server-side 2026-01-01). */
  since?: string;
  /** Comma list: shifts,receipts */
  resources?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onSync() {
    setBusy(true);
    setMsg(null);
    try {
      const qs = new URLSearchParams({ mode: "inline", kind });
      if (kind === "historical") {
        if (since) qs.set("since", since);
        if (resources) qs.set("resources", resources);
      }
      const res = await fetch(
        `/api/integrations/loyverse/sync?${qs.toString()}`,
        { method: "POST" },
      );
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        stats?: Record<string, number>;
      };
      if (!res.ok || !data.ok) {
        setMsg(data.message ?? "Sync falló");
        return;
      }
      const stats = data.stats
        ? Object.entries(data.stats)
            .map(([k, v]) => `${k}:${v}`)
            .join(" · ")
        : "";
      setMsg(`${data.message ?? "OK"}${stats ? ` (${stats})` : ""}`);
    } catch {
      setMsg("No se pudo contactar al sync.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className ?? "inline-flex flex-col gap-1"}>
      <Button type="button" variant="secondary" disabled={busy} onClick={onSync}>
        {busy ? "Sincronizando…" : label}
      </Button>
      {msg ? (
        <p className="max-w-xl text-xs text-[var(--muted-foreground)]">{msg}</p>
      ) : null}
    </div>
  );
}
