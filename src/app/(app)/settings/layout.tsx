/**
 * Settings subtree: shared width + scroll inside the app shell.
 * All settings derivatives use the same container so layouts match.
 */
export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 pb-8 pt-4 sm:px-6">
        {children}
      </div>
    </div>
  );
}
