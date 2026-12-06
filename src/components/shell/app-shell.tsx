"use client";

import { MobileNav } from "./mobile-nav";
import { Sidebar } from "./sidebar";
import { SidebarProvider } from "./sidebar-context";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <div className="flex h-dvh max-h-dvh overflow-hidden bg-[var(--background)] text-[var(--foreground)]">
        <Sidebar />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <MobileNav />
          <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
