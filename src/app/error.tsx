'use client';

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <main className="content">
      <h1>Something went wrong</h1>
      <p>Your saved records are safe. Try again, or reload the page.</p>
      <p className="helper">{error.message}</p>
      <button className="button primary" onClick={reset}>Try again</button>
    </main>
  );
}
