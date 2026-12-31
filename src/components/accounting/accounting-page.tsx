import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ACCOUNTING_BASE_PATH } from "@/modules/accounting/functions";

export const ACCOUNTING_CHAT_HREF = "/chat?agent=contabilidad";

export function ChatSupportButton({ className }: { className?: string }) {
  return (
    <Button asChild variant="outline" className={className}>
      <Link href={ACCOUNTING_CHAT_HREF}>
        <MessageCircle className="size-4" aria-hidden />
        Abrir chat
      </Link>
    </Button>
  );
}

export function AccountingPage({
  title,
  description,
  nested = false,
  action,
  children,
}: {
  title: string;
  description: string;
  nested?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const crumb = "hover:text-[var(--foreground)] hover:underline";
  return (
    <div className="relative flex flex-1 flex-col">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(ellipse_at_15%_0%,color-mix(in_srgb,var(--secondary)_65%,transparent),transparent_50%)]"
      />
      <div className="relative mx-auto w-full min-w-0 max-w-5xl px-4 py-8 sm:px-6 sm:py-10 md:px-8">
        <nav aria-label="Ruta" className="text-sm text-[var(--muted-foreground)]">
          <Link href="/inicio" className={crumb}>
            Inicio
          </Link>
          <span aria-hidden> / </span>
          {nested ? (
            <>
              <Link href={ACCOUNTING_BASE_PATH} className={crumb}>
                Contabilidad
              </Link>
              <span aria-hidden> / </span>
            </>
          ) : null}
          <span aria-current="page">{title}</span>
        </nav>

        <header className="mt-6 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <p className="font-[family-name:var(--font-display)] text-sm tracking-wide text-[var(--brand)]">
              NOESIS
            </p>
            <h1 className="mt-1 font-[family-name:var(--font-display)] text-3xl tracking-tight sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 max-w-prose text-base text-[var(--muted-foreground)]">{description}</p>
          </div>
          {action}
        </header>
        {children}
      </div>
    </div>
  );
}

export function AccountingNotice({
  tone = "info",
  className,
  children,
}: {
  tone?: "info" | "warning" | "error";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-3 py-2.5 text-sm",
        tone === "info" && "border-[var(--border)] bg-[var(--muted)]/30 text-[var(--muted-foreground)]",
        tone === "warning" && "border-amber-500/60 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100",
        tone === "error" && "border-red-500/40 bg-red-500/5 text-red-700 dark:text-red-300",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function AccountingForbidden() {
  return (
    <AccountingNotice className="mt-8 max-w-2xl">
      Tu rol no tiene acceso a las funciones de Contabilidad. Pide a un propietario o administrador el
      permiso «Exportar reportes».
    </AccountingNotice>
  );
}
