import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DevilWallet — DevilChain Wallet',
  description: 'Self-custody DevilChain wallet: Ed25519 keys, DVC transfers, staking and validator login.',
  icons: { icon: '/favicon.ico' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
