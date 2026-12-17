import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Espace fournisseur · Sylla Ferme', robots: { index: false } };

export default function LayoutFournisseur({ children }: { children: React.ReactNode }) {
  return <div style={{ background: 'var(--fond-gestion)', minHeight: '100vh' }}>{children}</div>;
}
