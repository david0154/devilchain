import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DevilSocial — DevilChain',
  description: 'DevilChain social feed: posts stored on DevilStorage, identity is your DVC wallet address.',
  icons: { icon: '/favicon.ico' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
