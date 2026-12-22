'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiGestion, deconnecter, jeton, Utilisateur, utilisateurConnecte } from '@/lib/api-gestion';
import { rattacherAppareil } from '@/lib/notifications';
import { BoutonNotifications } from './Notifications';
import { Cloche, FournisseurCompteur, PastilleMenu } from './Cloche';
import styles from './gestion.module.css';

const MENU = [
  { href: '/gestion', label: 'Tableau de bord' },
  { href: '/gestion/vente', label: 'Vente' },
  { href: '/gestion/achat', label: 'Achat' },
  { href: '/gestion/commandes', label: 'Commandes' },
  { href: '/gestion/caisse', label: 'Caisse', admin: true },
  { href: '/gestion/caisse?op=client', label: '⬇ Encaisser un client', admin: true, sous: true },
  { href: '/gestion/caisse?op=fournisseur', label: '⬆ Payer un fournisseur', admin: true, sous: true },
  { href: '/gestion/rapports', label: 'Rapports (PDF)' },
  { href: '/gestion/marges', label: 'Marges bénéficiaires', admin: true },
  { href: '/gestion/bilan', label: 'Bilan de l’année', admin: true },
  { href: '/gestion/livreurs', label: 'Livreurs' },
  { href: '/gestion/grands-clients', label: 'Grands clients' },
  { href: '/gestion/stock', label: 'Stock et lots' },
  { href: '/gestion/fournisseurs', label: 'Fournisseurs' },
  { href: '/gestion/pertes', label: 'Pertes' },
  { href: '/gestion/depenses', label: 'Dépenses' },
  { href: '/gestion/investissements', label: 'Investissements', admin: true },
  { href: '/gestion/assistant', label: 'Assistant IA' },
  { href: '/gestion/produits', label: 'Produits et prix', admin: true },
  { href: '/gestion/utilisateurs', label: 'Utilisateurs', admin: true },
];

export function CadreGestion({ children }: { children: React.ReactNode }) {
  const chemin = usePathname();
  const router = useRouter();
  const [pret, setPret] = useState(false);
  const [moi, setMoi] = useState<Utilisateur | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const page = chemin === '/gestion/connexion';

  useEffect(() => {
    const u = utilisateurConnecte();
    if (!page && (!jeton() || !u)) router.replace('/gestion/connexion');
    else if (u?.role === 'livreur' && chemin !== '/gestion/livraisons' && chemin !== '/gestion/rapports' && !page) router.replace('/gestion/livraisons');
    // « Mes livraisons » est l'écran des livreurs : l'équipe suit les livraisons dans « Commandes » et « Livreurs ».
    else if (u && u.role !== 'livreur' && chemin === '/gestion/livraisons') router.replace('/gestion/commandes');
    else {
      setMoi(u);
      setPret(true);
    }
  }, [page, router, chemin]);
  useEffect(() => setOuvert(false), [chemin]);
  // Rôle changé dans « Utilisateurs » depuis la connexion (ex. compte passé en livreur) : on se reconnecte pour avoir le bon écran.
  useEffect(() => {
    if (page || !jeton()) return;
    apiGestion<Utilisateur>('/moi')
      .then((vrai) => {
        if (vrai.role !== utilisateurConnecte()?.role) return deconnecter();
        return rattacherAppareil();
      })
      .catch(() => {});
  }, [page]);

  if (page) return <>{children}</>;
  if (!pret) return null;

  const liens = moi?.role === 'livreur' ? [{ href: '/gestion/livraisons', label: 'Mes livraisons' }, { href: '/gestion/rapports', label: 'Mon rapport (PDF)' }] : MENU.filter((m) => !m.admin || moi?.role === 'admin');
  const titrePage = liens.find((m) => m.href === chemin)?.label ?? 'Gestion';

  const estLivreur = moi?.role === 'livreur';
  const lienCompte = estLivreur ? '/gestion/livraisons' : '/gestion/commandes';

  return (
    <FournisseurCompteur livreur={estLivreur}>
    <div className={styles.cadre}>
      <header className={styles.barre}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icones/marque.svg" alt="" width={34} height={34} />
        <span className={styles.page}>{titrePage}</span>
        <Cloche livreur={estLivreur} />
        <button className={styles.burger} onClick={() => setOuvert(true)} aria-expanded={ouvert} aria-controls="menu-gestion">☰ Menu</button>
      </header>
      {ouvert && <div className={styles.voile} onClick={() => setOuvert(false)} />}
      <aside id="menu-gestion" className={`${styles.menu} ${ouvert ? styles.ouvert : ''}`}>
        <div className={styles.enteteMenu}>
          <strong className={styles.titre}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icones/marque.svg" alt="" width={40} height={40} />
            <span>
              Sylla Ferme <small>Lait et Œufs · Gestion</small>
            </span>
          </strong>
          <Cloche livreur={estLivreur} />
        </div>
        <nav>
          {liens.map((m) => (
            <Link key={m.href} href={m.href} aria-current={chemin === m.href ? 'page' : undefined} className={'sous' in m && m.sous ? styles.sousLien : undefined}>
              {m.label}
              {m.href === lienCompte && <PastilleMenu />}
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
    </FournisseurCompteur>
  );
}
