"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function SyncButton({
  className,
  label = "Sync → mirrors (PAT)",
}: {
  className?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onSync() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(
        "/api/integrations/loyverse/sync?mode=inline&kind=backfill",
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
