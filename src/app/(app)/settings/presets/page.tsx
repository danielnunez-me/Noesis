"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  SETTINGS_CONTENT_TOP,
  SETTINGS_PAGE_HEADER,
  SETTINGS_SUBTITLE,
} from "@/components/settings/settings-chrome";

type PresetRow = {
  agent: string;
  prompts: string[];
  isCustom: boolean;
  defaults: string[];
};

export default function PresetsSettingsPage() {
  const [presets, setPresets] = useState<PresetRow[]>([]);
  const [agent, setAgent] = useState("general");
  const [lines, setLines] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/settings/presets");
    const data = (await res.json()) as {
      presets?: PresetRow[];
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "No se pudieron cargar");
      setLoading(false);
      return;
    }
    const list = data.presets ?? [];
    setPresets(list);
    const current =
      list.find((p) => p.agent === agent) ?? list[0] ?? null;
    if (current) {
      setAgent(current.agent);
      setLines(current.prompts.join("\n"));
    }
    setError(null);
    setLoading(false);
  }, [agent]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial load only
  }, []);

  function onSelectAgent(next: string) {
    setAgent(next);
    const row = presets.find((p) => p.agent === next);
    setLines((row?.prompts ?? []).join("\n"));
    setMessage(null);
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    const prompts = lines
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const res = await fetch("/api/settings/presets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent, prompts }),
    });
    const data = (await res.json()) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo guardar");
      return;
    }
    setMessage("Sugerencias guardadas");
    await load();
  }

  async function onReset() {
    if (!confirm("¿Restaurar sugerencias por defecto de este módulo?")) return;
    setSaving(true);
    await fetch(`/api/settings/presets?agent=${encodeURIComponent(agent)}`, {
      method: "DELETE",
    });
    setSaving(false);
    setMessage("Restauradas las sugerencias por defecto");
    await load();
  }

  const current = presets.find((p) => p.agent === agent);

  return (
    <div className="w-full">
      <header className={SETTINGS_PAGE_HEADER}>
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Sugerencias del chat
        </h1>
        <p className={SETTINGS_SUBTITLE}>
          Edita las preguntas sugeridas por módulo. Se guardan por negocio
          (tenant) en Postgres; el chat las usa en lugar de los valores por
          defecto.
        </p>
      </header>

      {loading ? (
        <p className={`${SETTINGS_CONTENT_TOP} text-sm text-[var(--muted-foreground)]`}>
          Cargando…
        </p>
      ) : (
        <form onSubmit={onSave} className={`${SETTINGS_CONTENT_TOP} space-y-4`}>
          <label className="block text-sm">
            Módulo / agente
            <select
              value={agent}
              onChange={(e) => onSelectAgent(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[var(--foreground)]"
            >
              {presets.map((p) => (
                <option key={p.agent} value={p.agent}>
                  {p.agent}
                  {p.isCustom ? " · personalizado" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            Sugerencias (una por línea)
            <textarea
              value={lines}
              onChange={(e) => setLines(e.target.value)}
              rows={8}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 font-mono text-sm"
            />
          </label>

          {current?.isCustom ? (
            <p className="text-xs text-[var(--muted-foreground)]">
              Este módulo tiene sugerencias personalizadas.
            </p>
          ) : (
            <p className="text-xs text-[var(--muted-foreground)]">
              Usando valores por defecto del sistema.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando…" : "Guardar"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onReset()}
            >
              Restaurar defaults
            </Button>
          </div>
        </form>
      )}

      {message ? (
        <p className="mt-4 text-sm text-[var(--brand)]">{message}</p>
      ) : null}
      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
