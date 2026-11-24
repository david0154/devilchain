import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DevilChat — DevilChain',
  description: 'Wallet-to-wallet chat on DevilChain, persisted in DevilStorage.',
  icons: { icon: '/favicon.ico' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
