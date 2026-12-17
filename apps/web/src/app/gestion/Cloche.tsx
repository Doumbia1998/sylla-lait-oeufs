'use client';

import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiGestion, jeton } from '@/lib/api-gestion';
import styles from './gestion.module.css';

type Compteur = { nombre: number; derniereId: number; version?: string };

const EVENEMENT = 'sylla:maj';
/** Recharge les données de la page dès qu'une commande change (nouvelle commande, attribution, livraison, versement). */
export function useMiseAJourAuto(recharger: () => void) {
  const ref = useRef(recharger);
  ref.current = recharger;
  useEffect(() => {
    const f = () => ref.current();
    window.addEventListener(EVENEMENT, f);
    return () => window.removeEventListener(EVENEMENT, f);
  }, []);
}
const ContexteCompteur = createContext<{ nombre: number; rafraichir: () => void }>({ nombre: 0, rafraichir: () => {} });
export const useCompteur = () => useContext(ContexteCompteur);

/** Petit « ding » sans fichier son. */
function sonner() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      const t = ctx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    /* pas de son possible : ce n'est pas grave */
  }
}

/**
 * Surveille les commandes toutes les 8 secondes : nombre en rouge sur la cloche,
 * sur le menu et sur l'icône de l'application, et alerte quand une commande arrive.
 */
export function FournisseurCompteur({ livreur, children }: { livreur: boolean; children: React.ReactNode }) {
  const [c, setC] = useState<Compteur>({ nombre: 0, derniereId: 0 });
  const [alerte, setAlerte] = useState<string | null>(null);
  const precedent = useRef<number | null>(null);
  const version = useRef<string | null>(null);

  const rafraichir = useCallback(() => {
    if (!jeton()) return;
    apiGestion<Compteur>('/commandes/compteur')
      .then((n) => {
        if (precedent.current !== null && n.derniereId > precedent.current && n.nombre > 0) {
          setAlerte(livreur ? 'Nouvelle livraison pour vous !' : 'Nouvelle commande reçue !');
          sonner();
          navigator.vibrate?.([200, 100, 200]);
        }
        precedent.current = n.derniereId;
        if (version.current !== null && n.version !== undefined && n.version !== version.current) window.dispatchEvent(new Event(EVENEMENT));
        if (n.version !== undefined) version.current = n.version;
        setC(n);
        const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
        if (n.nombre > 0) nav.setAppBadge?.(n.nombre).catch(() => {});
        else nav.clearAppBadge?.().catch(() => {});
      })
      .catch(() => {});
  }, [livreur]);

  useEffect(() => {
    rafraichir();
    const t = setInterval(rafraichir, 8_000);
    const visible = () => document.visibilityState === 'visible' && rafraichir();
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [rafraichir]);

  useEffect(() => {
    if (!alerte) return;
    const t = setTimeout(() => setAlerte(null), 8000);
    return () => clearTimeout(t);
  }, [alerte]);

  const lien = livreur ? '/gestion/livraisons' : '/gestion/commandes';
  return (
    <ContexteCompteur.Provider value={{ nombre: c.nombre, rafraichir }}>
      {children}
      {alerte && (
        <Link href={lien} className={styles.toast} role="alert" onClick={() => setAlerte(null)}>
          <span className={styles.toastIcone}>🔔</span>
          <span>
            <strong>{alerte}</strong>
            <br />
            {livreur ? 'Touchez pour voir vos livraisons.' : `${c.nombre} commande${c.nombre > 1 ? 's' : ''} à attribuer à un livreur. Touchez pour voir.`}
          </span>
        </Link>
      )}
    </ContexteCompteur.Provider>
  );
}

/** Cloche avec le nombre en rouge. */
export function Cloche({ livreur }: { livreur: boolean }) {
  const { nombre } = useCompteur();
  const texte = livreur ? `${nombre} livraison${nombre > 1 ? 's' : ''} à faire` : `${nombre} nouvelle${nombre > 1 ? 's' : ''} commande${nombre > 1 ? 's' : ''} à attribuer`;
  return (
    <Link href={livreur ? '/gestion/livraisons' : '/gestion/commandes'} className={`${styles.cloche} ${nombre > 0 ? styles.sonne : ''}`} aria-label={texte} title={texte}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {nombre > 0 && <span className={styles.compte}>{nombre > 99 ? '99+' : nombre}</span>}
    </Link>
  );
}

/** Pastille rouge à côté d'un lien du menu. */
export function PastilleMenu() {
  const { nombre } = useCompteur();
  return nombre > 0 ? <span className={styles.pastilleMenu}>{nombre}</span> : null;
}
