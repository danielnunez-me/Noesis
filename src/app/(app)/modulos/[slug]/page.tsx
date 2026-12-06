import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getModuleBySlug } from "@/lib/modules/catalog";

export default async function ModuloHubPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const mod = getModuleBySlug(slug);

  if (!mod) notFound();

  const chatHref = `/chat?agent=${encodeURIComponent(mod.agent)}`;
  const primaryHref = mod.href && mod.slug !== "chat" ? mod.href : null;

  return (
    <div className="relative flex flex-1 flex-col">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(ellipse_at_15%_0%,color-mix(in_srgb,var(--secondary)_65%,transparent),transparent_50%)]"
      />

      <div className="relative mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12 md:px-8">
        <p className="text-sm text-[var(--muted-foreground)]">
          <Link
            href="/inicio"
            className="hover:text-[var(--foreground)] hover:underline"
          >
            Inicio
          </Link>
          <span aria-hidden> / </span>
          <span>{mod.name}</span>
        </p>

        <p className="mt-6 font-[family-name:var(--font-display)] text-sm tracking-wide text-[var(--brand)]">
          NOESIS
        </p>
        <h1 className="mt-1 font-[family-name:var(--font-display)] text-3xl tracking-tight sm:text-4xl">
          {mod.name}
        </h1>
        <p className="mt-4 max-w-prose text-base text-[var(--muted-foreground)]">
          {mod.description}
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          {primaryHref ? (
            <Button asChild>
              <Link href={primaryHref}>Abrir módulo</Link>
            </Button>
          ) : null}
          <Button asChild variant={primaryHref ? "outline" : "default"}>
            <Link href={chatHref}>Abrir chat</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/inicio">Volver al inicio</Link>
          </Button>
        </div>

        <p className="mt-10 border-t border-[var(--border)] pt-6 text-xs text-[var(--muted-foreground)]">
          Vista provisional. La UI de dominio llegará en la Fase 2; por ahora el
          chat usa el contexto del agente «{mod.agent}».
        </p>
      </div>
    </div>
  );
}
