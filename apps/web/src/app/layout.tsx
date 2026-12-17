import type { Metadata, Viewport } from 'next';
import './globals.css';
import { EnregistrerSW } from '@/components/EnregistrerSW';
import { TablesMobiles } from '@/components/TablesMobiles';

export const metadata: Metadata = {
  title: 'Sylla Ferme - Lait et Œufs',
  description: 'Lait frais, fenê sucré ou nature et œufs frais, livrés chaque matin. Commandez en ligne ou sur WhatsApp.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icones/marque.svg', type: 'image/svg+xml' },
      { url: '/icones/favicon-48.png', sizes: '48x48', type: 'image/png' },
    ],
    apple: '/icones/apple-icone-ferme.png',
  },
  appleWebApp: { capable: true, title: 'Sylla Ferme', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#1B3A8C', width: 'device-width', initialScale: 1 };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        {children}
        <EnregistrerSW />
        <TablesMobiles />
      </body>
    </html>
  );
}
