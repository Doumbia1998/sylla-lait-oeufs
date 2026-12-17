'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { deconnecter, jeton } from '@/lib/api-gestion';
import styles from './gestion.module.css';

const MENU = [
  { href: '/gestion', label: 'Tableau de bord' },
  { href: '/gestion/commandes', label: 'Commandes' },
  { href: '/gestion/stock', label: 'Stock et lots' },
  { href: '/gestion/pertes', label: 'Pertes' },
  { href: '/gestion/assistant', label: 'Assistant IA' },
];

export default function LayoutGestion({ children }: { children: React.ReactNode }) {
  const chemin = usePathname();
  const router = useRouter();
  const [pret, setPret] = useState(false);
  const page = chemin === '/gestion/connexion';

  useEffect(() => {
    if (!page && !jeton()) router.replace('/gestion/connexion');
    else setPret(true);
  }, [page, router]);

  if (page) return <>{children}</>;
  if (!pret) return null;

  return (
    <div className={styles.cadre}>
      <aside className={styles.menu}>
        <strong className={styles.titre}>Sylla Ferme <span>Lait et Œufs · Gestion</span></strong>
        <nav>
          {MENU.map((m) => (
            <Link key={m.href} href={m.href} aria-current={chemin === m.href ? 'page' : undefined}>
              {m.label}
            </Link>
          ))}
        </nav>
        <button className={styles.sortir} onClick={deconnecter}>Se déconnecter</button>
      </aside>
      <main className={styles.contenu}>{children}</main>
    </div>
  );
}
