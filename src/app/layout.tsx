import type {Metadata, Viewport} from 'next';
import './globals.css';
import { FirebaseClientProvider } from '@/firebase';
import { Toaster } from '@/components/ui/toaster';
import { SplashScreen } from '@/components/brand/SplashScreen';
import { Suspense } from 'react';

export const metadata: Metadata = {
  title: 'Haqooq Ud Deen | Institutional Suite',
  description: 'A premium institutional management system for HAQOOQ UD DEEN. Developed by Dar Suhail Ashraf and Managed by Zakir Hussain Shah.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Haqooq Ud Deen',
  },
  icons: {
    icon: '/favicon.ico',
    apple: '/apple-icon.png',
  }
};

export const viewport: Viewport = {
  themeColor: '#000000',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      </head>
      <body className="font-body antialiased selection:bg-primary/20 bg-black text-white min-h-screen overflow-x-hidden">
        <Suspense fallback={<div className="bg-black min-h-screen" />}>
          <FirebaseClientProvider>
            <SplashScreen />
            {children}
            <Toaster />
          </FirebaseClientProvider>
        </Suspense>
      </body>
    </html>
  );
}
