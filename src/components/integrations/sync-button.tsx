"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type SyncKind = "backfill" | "incremental" | "historical" | "backoffice";

export function SyncButton({
  className,
  label = "Sync → mirrors (PAT)",
  kind = "backfill",
  since,
  resources,
  forceFull = false,
}: {
  className?: string;
  label?: string;
  kind?: SyncKind;
  /** ISO start for historical (default server-side 2026-01-01 when forceFull). */
  since?: string;
  /** Comma list: shifts,receipts or BO resources */
  resources?: string;
  /** When true, historical ignores watermarks and re-pulls full window. */
  forceFull?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tone, setTone] = useState<"ok" | "warn" | "err" | null>(null);

  async function onSync() {
    setBusy(true);
    setMsg(null);
    setTone(null);
    try {
      if (kind === "backoffice") {
        const qs = new URLSearchParams();
        if (resources) qs.set("resources", resources);
        if (forceFull) qs.set("force", "1");
        else qs.set("resume", "1");
        const res = await fetch(
          `/api/integrations/loyverse/backoffice/sync?${qs.toString()}`,
          { method: "POST" },
        );
        const data = (await res.json()) as {
          ok?: boolean;
          message?: string;
          resumed?: boolean;
          forceFull?: boolean;
          stats?: Record<string, number>;
        };
        if (!res.ok || !data.ok) {
          setTone(res.status === 503 ? "warn" : "err");
          setMsg(data.message ?? "Sync Back Office falló");
          return;
        }
        const stats = data.stats
          ? Object.entries(data.stats)
              .map(([k, v]) => `${k}:${v}`)
              .join(" · ")
          : "";
        setTone("ok");
        setMsg(`${data.message ?? "OK"}${stats ? ` (${stats})` : ""}`);
        return;
      }
      const qs = new URLSearchParams({ mode: "inline", kind });
      if (kind === "historical") {
        if (since) qs.set("since", since);
        if (resources) qs.set("resources", resources);
        if (forceFull) qs.set("force", "1");
        else qs.set("resume", "1");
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
        setTone(res.status === 503 ? "warn" : "err");
        setMsg(data.message ?? "Sync falló");
        return;
      }
      const stats = data.stats
        ? Object.entries(data.stats)
            .map(([k, v]) => `${k}:${v}`)
            .join(" · ")
        : "";
      setTone("ok");
      setMsg(`${data.message ?? "OK"}${stats ? ` (${stats})` : ""}`);
    } catch {
      setTone("err");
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
        <p
          className={
            tone === "ok"
              ? "max-w-xl text-xs text-emerald-800 dark:text-emerald-200"
              : tone === "warn"
                ? "max-w-xl text-xs text-amber-800 dark:text-amber-200"
                : tone === "err"
                  ? "max-w-xl text-xs text-red-800 dark:text-red-200"
                  : "max-w-xl text-xs text-[var(--muted-foreground)]"
          }
        >
          {msg}
        </p>
      ) : null}
    </div>
  );
}
