import type { Metadata, Viewport } from 'next';
import './globals.css';
import '@fontsource-variable/montserrat';

export const metadata: Metadata = {
  title: 'Gate 31',
  description: 'Browser DJ software: two decks, BPM and key analysis, auto-sync, EQ, effects and a sampler.',
  icons: { icon: '/logo.svg', apple: '/apple-touch-icon.png' },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Gate 31', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: [{ media: '(prefers-color-scheme: light)', color: '#E8EEF6' }, { media: '(prefers-color-scheme: dark)', color: '#5F6F94' }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="system" suppressHydrationWarning>
      <head>
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
