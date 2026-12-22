'use client';

import { useEffect, useState } from 'react';
import {
  activerNotifications,
  desactiverNotifications,
  envoyerEssai,
  EtatNotifications,
  etatNotifications,
} from '@/lib/notifications';
import styles from './gestion.module.css';

const AIDE: Partial<Record<EtatNotifications, string>> = {
  'iphone-a-installer':
    "Sur iPhone et iPad : touchez Partager puis « Sur l'écran d'accueil », ouvrez l'application installée, puis activez les notifications ici (iOS 16.4 ou plus récent).",
  refuse: 'Les notifications sont bloquées. Autorisez-les dans les réglages du site ou de l’application, puis revenez ici.',
  'non-supporte': 'Ce navigateur ne reçoit pas les notifications. Utilisez Chrome sur Android ou l’application installée sur iPhone.',
};

/** Bouton du menu : recevoir une notification à chaque nouvelle commande sur cet appareil. */
export function BoutonNotifications() {
  const [etat, setEtat] = useState<EtatNotifications>('chargement');
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    etatNotifications().then(setEtat).catch(() => setEtat('non-supporte'));
  }, []);

  async function basculer() {
    setOccupe(true);
    setMessage(null);
    try {
      if (etat === 'actif') {
        setEtat(await desactiverNotifications());
      } else {
        const nouvel = await activerNotifications();
        setEtat(nouvel);
        if (nouvel === 'actif') {
          const r = await envoyerEssai();
          setMessage(r.envoyees > 0 ? 'Activées. Une notification d’essai vient d’être envoyée.' : 'Activées.');
        }
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setOccupe(false);
    }
  }

  if (etat === 'chargement') return null;
  const possible = etat === 'actif' || etat === 'inactif';
  return (
    <div className={styles.notifs}>
      {possible ? (
        <button className={styles.sortir} onClick={basculer} disabled={occupe}>
          {etat === 'actif' ? '🔔 Notifications activées' : '🔕 Activer les notifications'}
        </button>
      ) : (
        <p>🔕 {AIDE[etat]}</p>
      )}
      {message && <p>{message}</p>}
    </div>
  );
}
