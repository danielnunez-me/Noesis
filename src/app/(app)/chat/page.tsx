"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ModuleChat } from "@/components/chat/module-chat";

function ChatFromQuery() {
  const searchParams = useSearchParams();
  const agent = searchParams.get("agent")?.trim() || "general";
  return <ModuleChat key={agent} agent={agent} />;
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--muted-foreground)]">
          Cargando chat…
        </div>
      }
    >
      <ChatFromQuery />
    </Suspense>
  );
}
