/**
 * Dashboard route group layout
 * Route group placeholder for future authenticated dashboard routes.
 * Sign-in is checked by Supabase, not by route guards.
 */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
