import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function SettingsPage() {
  return (
    <div className="w-full">
      <header className="sticky top-0 z-10 -mx-4 border-b border-[var(--border)] bg-[var(--background)]/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Ajustes
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          Configuración del negocio y conexiones. Idioma por defecto: español.
        </p>
      </header>

      <section className="mt-8 space-y-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
          Integraciones
        </h2>
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] py-4">
          <div>
            <p className="font-medium">Integraciones (por categoría)</p>
            <p className="text-sm text-[var(--muted-foreground)]">
              POS · IA · Mensajería — editar config sin reiniciar conexiones
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/settings/integraciones">Abrir</Link>
          </Button>
        </div>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
          Administración
        </h2>
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] py-4">
          <div>
            <p className="font-medium">Usuarios y roles</p>
            <p className="text-sm text-[var(--muted-foreground)]">
              Cuentas, estado y permisos por rol (sin registro público)
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/settings/usuarios">Abrir</Link>
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] py-4">
          <div>
            <p className="font-medium">Gestión de datos</p>
            <p className="text-sm text-[var(--muted-foreground)]">
              Tablas Postgres: mirrors Loyverse (lectura) y registros manuales
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/settings/datos">Abrir</Link>
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] py-4">
          <div>
            <p className="font-medium">Sugerencias del chat</p>
            <p className="text-sm text-[var(--muted-foreground)]">
              Editar prompts sugeridos por módulo
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/settings/presets">Abrir</Link>
          </Button>
        </div>
      </section>

      <section className="mt-8 space-y-2 text-sm text-[var(--muted-foreground)]">
        <p>Roles MVP: Owner, Admin, Accountant, Manager, Cashier, Custom.</p>
        <p>
          Auth: Better Auth (email/contraseña). Registro público desactivado.
        </p>
      </section>
    </div>
  );
}
