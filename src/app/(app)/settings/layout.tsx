/**
 * Settings subtree: ensure sticky headers + nested pages scroll inside the app shell.
 */
export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
