import type { Metadata, Viewport } from 'next';
import { CadreGestion } from './CadreGestion';

// Application à part sur le téléphone : « Sylla Gestion », icône verte.
export const metadata: Metadata = {
  title: 'Gestion · Sylla Ferme',
  manifest: '/gestion.webmanifest',
  icons: { icon: '/icones/icone-gestion-192.png', apple: '/icones/apple-icone-gestion.png' },
  appleWebApp: { capable: true, title: 'Sylla Gestion', statusBarStyle: 'default' },
  robots: { index: false },
};

export const viewport: Viewport = { themeColor: '#1F6B3A' };

export default function LayoutGestion({ children }: { children: React.ReactNode }) {
  return <CadreGestion>{children}</CadreGestion>;
}
