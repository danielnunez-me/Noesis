"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LOYVERSE_DELETABLE } from "@/modules/integrations/loyverse/constants";

export type DeleteMode = "local" | "loyverse";

type Props = {
  open: boolean;
  resourceLabel: string;
  writable: string;
  rowLabel: string;
  saving: boolean;
  onClose: () => void;
  onConfirmLocal: () => void;
  onConfirmLoyverse: () => void;
};

function isOfficiallyDeletable(writable: string): boolean {
  return (LOYVERSE_DELETABLE as readonly string[]).includes(writable);
}

export function DatosDeleteDialog(props: Props) {
  const {
    open,
    resourceLabel,
    writable,
    rowLabel,
    saving,
    onClose,
    onConfirmLocal,
    onConfirmLoyverse,
  } = props;
  const canLoyverse = isOfficiallyDeletable(writable);
  const [mode, setMode] = useState<DeleteMode>("local");
  const [posConfirmOpen, setPosConfirmOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode("local");
    setPosConfirmOpen(false);
  }, [open, rowLabel]);

  if (!open) return null;

  function requestPrimary() {
    if (mode === "local") {
      onConfirmLocal();
      return;
    }
    setPosConfirmOpen(true);
  }

  return (
    <>
      <div className="fixed inset-0 z-[55] flex items-center justify-center p-4">
        <button
          type="button"
          className="absolute inset-0 bg-[color-mix(in_srgb,var(--foreground)_45%,transparent)]"
          aria-label="Cerrar"
          onClick={onClose}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="datos-delete-title"
          className="relative z-10 w-full max-w-sm rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 shadow-xl"
        >
          <h3
            id="datos-delete-title"
            className="font-[family-name:var(--font-display)] text-lg"
          >
            Eliminar {resourceLabel}
          </h3>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            <span className="font-medium text-[var(--foreground)]">
              {rowLabel}
            </span>
            . Elige cómo eliminar:
          </p>

          <fieldset className="mt-4 space-y-2">
            <legend className="sr-only">Modo de eliminación</legend>
            {(
              [
                {
                  id: "local" as const,
                  title: "Solo local",
                  desc: "Soft-delete en Postgres (mirror). Loyverse no cambia.",
                },
                {
                  id: "loyverse" as const,
                  title: "Eliminar en Loyverse (POS)",
                  desc: canLoyverse
                    ? "DELETE oficial en el POS. Requiere confirmación extra."
                    : "Este recurso no admite DELETE oficial en Loyverse.",
                  disabled: !canLoyverse,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={"disabled" in opt && opt.disabled}
                onClick={() => setMode(opt.id)}
                className={cn(
                  "w-full rounded-md border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  mode === opt.id
                    ? "border-[var(--foreground)] bg-[var(--muted)]/40"
                    : "border-[var(--border)] hover:bg-[var(--muted)]/20",
                )}
              >
                <div className="text-sm font-medium">{opt.title}</div>
                <div className="text-[11px] text-[var(--muted-foreground)]">
                  {opt.desc}
                </div>
              </button>
            ))}
          </fieldset>

          {mode === "loyverse" ? (
            <p className="mt-3 rounded-md border border-red-500/40 bg-red-500/5 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              Esto borrará el registro en vivo en tu POS Loyverse (API oficial).
              Deberás confirmar de nuevo antes de enviar.
            </p>
          ) : (
            <p className="mt-3 rounded-md border border-[var(--border)] bg-[var(--muted)]/25 px-3 py-2 text-xs text-[var(--muted-foreground)]">
              Solo marca el mirror como eliminado. El POS no se toca.
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              variant={mode === "loyverse" ? "default" : "default"}
              disabled={saving || (mode === "loyverse" && !canLoyverse)}
              onClick={requestPrimary}
              className={
                mode === "loyverse"
                  ? "bg-red-700 text-white hover:bg-red-800"
                  : undefined
              }
            >
              {saving
                ? "Eliminando…"
                : mode === "loyverse"
                  ? "Continuar…"
                  : "Eliminar solo local"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </div>
      </div>

      {posConfirmOpen ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-[color-mix(in_srgb,var(--foreground)_45%,transparent)]"
            aria-label="Cerrar confirmación"
            onClick={() => setPosConfirmOpen(false)}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="loyverse-delete-confirm-title"
            className="relative z-10 w-full max-w-sm rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 shadow-xl"
          >
            <h3
              id="loyverse-delete-confirm-title"
              className="font-[family-name:var(--font-display)] text-lg"
            >
              Confirmar eliminación en Loyverse
            </h3>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Se enviará un DELETE oficial a Loyverse para{" "}
              <strong>{rowLabel}</strong> ({resourceLabel}). Esto afecta el POS
              en vivo. ¿Continuar?
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={saving}
                className="bg-red-700 text-white hover:bg-red-800"
                onClick={() => {
                  setPosConfirmOpen(false);
                  onConfirmLoyverse();
                }}
              >
                {saving ? "Eliminando…" : "Sí, eliminar en el POS"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPosConfirmOpen(false)}
              >
                Cancelar
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
