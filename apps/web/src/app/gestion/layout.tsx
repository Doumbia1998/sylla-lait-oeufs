import type { Metadata, Viewport } from 'next';
import { CadreGestion } from './CadreGestion';

// Application à part sur le téléphone : « Sylla Gestion ».
export const metadata: Metadata = {
  title: 'Gestion · Sylla Ferme',
  manifest: '/gestion.webmanifest',
  icons: {
    icon: [
      { url: '/icones/marque.svg', type: 'image/svg+xml' },
      { url: '/icones/favicon-48.png', sizes: '48x48', type: 'image/png' },
    ],
    apple: '/icones/apple-icone-gestion.png',
  },
  appleWebApp: { capable: true, title: 'Sylla Gestion', statusBarStyle: 'default' },
  robots: { index: false },
};

export const viewport: Viewport = { themeColor: '#1e3a8a' };

export default function LayoutGestion({ children }: { children: React.ReactNode }) {
  return <CadreGestion>{children}</CadreGestion>;
}
