import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SwRegister } from '@/components/SwRegister';

export const metadata: Metadata = {
  title: 'Lazer Studio — Müştəri & Seans İdarəetmə',
  description: 'Lazer epilyasiya salonu üçün iPhone PWA idarəetmə platforması',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Lazer Studio',
  },
  icons: {
    icon: '/icon-192.png',
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#FAF8F5',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="az">
      <body className="min-h-[100dvh] bg-[#FAF8F5] text-[#17201C] antialiased selection:bg-[#1E2925] selection:text-white">
        <SwRegister />
        {children}
      </body>
    </html>
  );
}
