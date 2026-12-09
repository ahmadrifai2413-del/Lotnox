import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lotnox — H100 bill simulator',
  description: 'See how a change in H100 rental prices could affect your GPU bill and what an index hedge could offset.',
  icons: { icon: { url: '/lotnox.svg', type: 'image/svg+xml' } },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
