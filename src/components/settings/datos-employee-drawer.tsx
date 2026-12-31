"use client";

import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  open: boolean;
  row: Record<string, unknown> | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
};

/**
 * Local-only employee drawer — edits Noesis «Rol» in Postgres.
 * Never writes to Loyverse.
 */
export function DatosEmployeeDrawer(props: Props) {
  const { open, row, onClose, onSaved, onError } = props;
  const [role, setRole] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !row) return;
    setRole(String(row.rol ?? row.role ?? ""));
  }, [open, row]);

  if (!open || !row) return null;

  const externalId = String(row.externalId ?? "");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!externalId) {
      onError("Empleado sin externalId.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/settings/datos/mirror", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resource: "employees",
          externalId,
          patch: { role: role.trim() || null, rol: role.trim() || null },
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar");
      onSaved("Rol guardado solo en Noesis (local). Loyverse no cambia.");
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/45"
        aria-label="Cerrar panel"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-lg">
              Empleado
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Datos locales · sin escritura a Loyverse
            </p>
          </div>
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--muted)]"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <form onSubmit={(e) => void onSubmit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm">
            <p className="rounded-md border border-[var(--border)] bg-[var(--muted)]/25 px-3 py-2 text-xs text-[var(--muted-foreground)]">
              Nombre, email y demás campos vienen del mirror Loyverse (solo
              lectura aquí). El <strong>Rol</strong> se guarda solo en la base
              de datos de Noesis.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nombre" value={String(row.name ?? "—")} />
              <Field label="Email" value={String(row.email ?? "—")} />
              <Field
                label="Owner"
                value={row.isOwner ? "Sí" : "No"}
              />
              <Field label="ID Loyverse" value={externalId || "—"} />
            </div>
            <label className="block text-sm">
              Rol
              <input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Ej. Cajero, Gerente, Barra…"
                maxLength={64}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
              <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
                Campo local de Noesis. No se envía a Loyverse.
              </span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando…" : "Guardar local"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </form>
      </aside>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
        {label}
      </p>
      <p className="mt-0.5 break-words">{value}</p>
    </div>
  );
}
