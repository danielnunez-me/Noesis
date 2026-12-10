"use client";

import { TopNav } from "./top-nav";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-[var(--background)] text-[var(--foreground)]">
      <TopNav />
      {/* Default: page content scrolls. Chat opts into overflow-hidden itself. */}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        {children}
      </main>
    </div>
  );
}
