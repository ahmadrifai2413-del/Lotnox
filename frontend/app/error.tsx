"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="wrap error-page">
      <h1>Compute Market couldn’t load</h1>
      <p>Refresh the dashboard to try loading the session again.</p>
      <button className="primary-button" onClick={reset}>Try again</button>
    </main>
  );
}
