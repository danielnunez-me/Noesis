/** Build a short conversation title from the first user message. */
export function titleFromUserText(text: string, max = 52): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "Nueva conversación";
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1).trimEnd()}…`;
}

/** True when the title is still a module placeholder, not topic-derived. */
export function isPlaceholderTitle(title: string | null | undefined): boolean {
  if (!title?.trim()) return true;
  const t = title.trim();
  if (t === "Nueva conversación") return true;
  if (t.startsWith("Chat · ")) return true;
  return false;
}
