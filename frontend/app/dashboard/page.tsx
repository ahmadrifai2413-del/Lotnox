import type { Metadata } from 'next';
import { Brand } from '../../components/brand';
import { Dashboard } from '../../components/dashboard/dashboard';
import { readMockDashboard } from '../../lib/api/client';
import './dashboard.css';

export const metadata: Metadata = {
  title: 'Lotnox — Trading dashboard',
  description: 'Explore the H100 market and simulate your GPU rental bill in the Lotnox demo dashboard.',
};

export default function DashboardPage() {
  const mode = process.env.NEXT_PUBLIC_APP_MODE ?? 'mock';
  if (mode === 'mock') return <Dashboard data={readMockDashboard()} />;

  if (mode === 'devnet') {
    const demoPath = process.env.NEXT_PUBLIC_DEMO_DASHBOARD_PATH;
    const demoHref = demoPath && /^\/(?:[a-z0-9_-]+\/)+$/i.test(demoPath) ? demoPath : undefined;
    return <Dashboard demoHref={demoHref} />;
  }

  return (
    <main className="dashboard-blocked">
      <Brand />
      <h1>Dashboard unavailable</h1>
      <p>The configured application mode is unsupported.</p>
      <a className="button button-outline" href="/">Back to homepage</a>
    </main>
  );
}
