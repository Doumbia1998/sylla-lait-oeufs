import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Nôno Kené frais · Lait naturel de la ferme',
  description: 'Lait frais, fenê sucré ou nature et œufs frais, livrés chaque matin. Commandez en ligne ou sur WhatsApp.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = { themeColor: '#1B3A8C', width: 'device-width', initialScale: 1 };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
