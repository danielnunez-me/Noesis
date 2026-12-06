import Link from "next/link";
import { ERP_MODULES } from "@/lib/modules/catalog";

export default function InicioPage() {
  return (
    <div className="relative flex flex-1 flex-col">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_20%_0%,color-mix(in_srgb,var(--secondary)_70%,transparent),transparent_55%),radial-gradient(ellipse_at_90%_10%,color-mix(in_srgb,#c4a574_28%,transparent),transparent_45%)]"
      />

      <section className="relative mx-auto w-full max-w-5xl px-4 pb-4 pt-8 sm:px-6 sm:pt-12 md:px-8">
        <p className="font-[family-name:var(--font-display)] text-4xl tracking-tight text-[var(--brand)] sm:text-5xl md:text-6xl">
          NOESIS
        </p>
        <h1 className="mt-3 max-w-xl font-[family-name:var(--font-display)] text-xl text-[var(--foreground)] sm:text-2xl">
          Elige un módulo de tu negocio
        </h1>
        <p className="mt-2 max-w-lg text-sm text-[var(--muted-foreground)] sm:text-base">
          Agentes ERP listos para guiarte. Abre un módulo o entra al chat
          general cuando lo necesites.
        </p>
      </section>

      <section
        aria-label="Módulos ERP"
        className="relative mx-auto w-full max-w-5xl flex-1 px-4 pb-12 sm:px-6 md:px-8"
      >
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4">
          {ERP_MODULES.map((mod, i) => {
            const href =
              mod.href ??
              (mod.slug === "chat" ? "/chat" : `/modulos/${mod.slug}`);
            return (
              <li key={mod.slug}>
                <Link
                  href={href}
                  className="module-link-enter group flex flex-col border-b border-[var(--border)] py-4 transition-colors hover:border-[var(--brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                  style={{ animationDelay: `${i * 35}ms` }}
                >
                  <span className="font-[family-name:var(--font-display)] text-base text-[var(--foreground)] transition-colors group-hover:text-[var(--brand)] sm:text-lg">
                    {mod.name}
                  </span>
                  <span className="mt-1 text-xs text-[var(--muted-foreground)] sm:text-sm">
                    {mod.short}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
