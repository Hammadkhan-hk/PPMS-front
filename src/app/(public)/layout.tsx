/**
 * Public route group layout
 * Route group placeholder for future public (unauthenticated) routes.
 * Current demo does not use Next.js auth or route-level guards.
 */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
