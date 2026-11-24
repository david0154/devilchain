import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DevilScan — DevilChain Explorer',
  description: 'Blockchain explorer for DevilChain Network. Search blocks, transactions, wallets, validators, DVC coin.',
  keywords: 'DevilChain, DVC, DVL, DevilCoin, blockchain explorer, cryptocurrency',
  icons: { icon: '/favicon.ico', shortcut: '/devilscan_logo.png', apple: '/devilscan_logo.png' },
  openGraph: {
    title: 'DevilScan — DevilChain Explorer',
    description: 'Explore the DevilChain blockchain network',
    type: 'website',
  },
};

// System font stack: no network fetch at build time (works offline / in CI).
const fontStack =
  "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: fontStack }}>{children}</body>
    </html>
  );
}
