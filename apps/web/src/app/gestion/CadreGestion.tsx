'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { deconnecter, jeton, Utilisateur, utilisateurConnecte } from '@/lib/api-gestion';
import { BoutonNotifications } from './Notifications';
import styles from './gestion.module.css';

const MENU = [
  { href: '/gestion', label: 'Tableau de bord' },
  { href: '/gestion/commandes', label: 'Commandes' },
  { href: '/gestion/livreurs', label: 'Livreurs' },
  { href: '/gestion/grands-clients', label: 'Grands clients' },
  { href: '/gestion/stock', label: 'Stock et lots' },
  { href: '/gestion/fournisseurs', label: 'Fournisseurs' },
  { href: '/gestion/pertes', label: 'Pertes' },
  { href: '/gestion/assistant', label: 'Assistant IA' },
  { href: '/gestion/produits', label: 'Produits et prix', admin: true },
  { href: '/gestion/utilisateurs', label: 'Utilisateurs', admin: true },
];

export function CadreGestion({ children }: { children: React.ReactNode }) {
  const chemin = usePathname();
  const router = useRouter();
  const [pret, setPret] = useState(false);
  const [moi, setMoi] = useState<Utilisateur | null>(null);
  const page = chemin === '/gestion/connexion';

  useEffect(() => {
    const u = utilisateurConnecte();
    if (!page && (!jeton() || !u)) router.replace('/gestion/connexion');
    else if (u?.role === 'livreur' && chemin !== '/gestion/livraisons' && !page) router.replace('/gestion/livraisons');
    else {
      setMoi(u);
      setPret(true);
    }
  }, [page, router]);

  if (page) return <>{children}</>;
  if (!pret) return null;

  return (
    <div className={styles.cadre}>
      <aside className={styles.menu}>
        <strong className={styles.titre}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icones/marque.svg" alt="" width={40} height={40} />
          <span>
            Sylla Ferme <small>Lait et Œufs · Gestion</small>
          </span>
        </strong>
        <nav>
          {(moi?.role === 'livreur' ? [{ href: '/gestion/livraisons', label: 'Mes livraisons' }] : MENU.filter((m) => !m.admin || moi?.role === 'admin')).map((m) => (
            <Link key={m.href} href={m.href} aria-current={chemin === m.href ? 'page' : undefined}>
              {m.label}
            </Link>
          ))}
        </nav>
        <BoutonNotifications />
        {moi && (
          <p className={styles.moi}>
            Connecté : <strong>{moi.nom}</strong> · {{ admin: 'administrateur', employe: 'employé', livreur: 'livreur' }[moi.role]}
          </p>
        )}
        <button className={styles.sortir} onClick={deconnecter}>Se déconnecter</button>
      </aside>
      <main className={styles.contenu}>{children}</main>
    </div>
  );
}
