/**
 * Public route group layout
 * Route group placeholder for future public (unauthenticated) routes.
 * Sign-in is checked by Supabase, not by route guards.
 */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
