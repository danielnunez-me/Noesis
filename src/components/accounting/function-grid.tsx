import Link from "next/link";
import { ArrowRight, Calculator, type LucideIcon } from "lucide-react";
import {
  accountingFunctionHref,
  type AccountingFunction,
  type AccountingFunctionIcon,
} from "@/modules/accounting/functions";

const ICONS: Record<AccountingFunctionIcon, LucideIcon> = {
  calculator: Calculator,
};

export function FunctionGrid({ functions }: { functions: AccountingFunction[] }) {
  return (
    <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {functions.map((fn, i) => {
        const Icon = ICONS[fn.icon];
        return (
          <li key={fn.slug} className="module-link-enter" style={{ animationDelay: `${i * 35}ms` }}>
            <Link
              href={accountingFunctionHref(fn)}
              className="group flex h-full flex-col rounded-lg border border-[var(--border)] bg-[var(--background)] p-5 transition-colors hover:border-[var(--brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              <span className="inline-flex size-10 items-center justify-center rounded-md bg-[var(--secondary)] text-[var(--brand)]">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="mt-4 font-[family-name:var(--font-display)] text-lg transition-colors group-hover:text-[var(--brand)]">
                {fn.name}
              </span>
              <span className="mt-1.5 flex-1 text-sm text-[var(--muted-foreground)]">{fn.description}</span>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--brand)]">
                Abrir
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
