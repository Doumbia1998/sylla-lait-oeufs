'use client';

import { useState } from 'react';

function cleEnOctets(base64: string) {
  const b = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
}

/** « Me prévenir » : notification sur ce téléphone quand le produit revient en stock. */
export function BoutonAlerte({ produitId, nom, compact }: { produitId: number; nom: string; compact?: boolean }) {
  const [etat, setEtat] = useState<'pret' | 'encours' | 'ok' | 'erreur'>('pret');
  const [message, setMessage] = useState('');

  async function activer() {
    setEtat('encours');
    try {
      const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const installee = window.matchMedia('(display-mode: standalone)').matches;
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        throw new Error(
          iphone && !installee
            ? "Sur iPhone : ajoutez d'abord le site à l'écran d'accueil (Partager → Sur l'écran d'accueil), puis réessayez."
            : 'Ce téléphone ne permet pas les alertes. Écrivez-nous sur WhatsApp.',
        );
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Autorisez les notifications pour être prévenu.');
      const { cle } = await fetch('/api/notifications/cle').then((r) => r.json());
      const reg = await navigator.serviceWorker.ready;
      const abo = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleEnOctets(cle) }));
      const r = await fetch('/api/alertes-stock', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ produitId, ...abo.toJSON() }),
      });
      if (!r.ok) throw new Error("L'alerte n'a pas pu être enregistrée. Réessayez.");
      setEtat('ok');
      setMessage(`C'est noté : vous serez prévenu dès que « ${nom} » revient.`);
    } catch (e) {
      setEtat('erreur');
      setMessage(e instanceof Error ? e.message : 'Erreur');
    }
  }

  if (etat === 'ok') return <span className="alerte-ok" role="status">🔔 {compact ? 'Vous serez prévenu' : message}</span>;
  return (
    <span className="alerte-stock">
      <button type="button" className="bouton clair" onClick={activer} disabled={etat === 'encours'}>
        🔔 {etat === 'encours' ? 'Un instant…' : 'Me prévenir'}
      </button>
      {etat === 'erreur' && <small className="erreur" role="alert">{message}</small>}
    </span>
  );
}

/** Pastille de disponibilité d'un produit. */
export function PastilleStock({ disponible }: { disponible?: number | null }) {
  if (disponible == null) return null;
  if (disponible <= 0) return <span className="pastille rouge">Épuisé</span>;
  if (disponible <= 10) return <span className="pastille orange">Plus que {disponible}</span>;
  return <span className="pastille vert">Disponible</span>;
}
