'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { estInstallee, estIos } from '@/lib/appareil';
import { EtapesIphone } from './EtapesIphone';

type InviteInstallation = Event & { prompt: () => Promise<void> };

const CLE_FERMEE = 'installation-fermee';
const SEMAINE = 7 * 24 * 3600 * 1000;
/** Pages où l'iPhone propose l'installation tout seul. Ailleurs, le bandeau gênerait une commande ou une vente. */
const PAGES_IOS = ['/', '/portail', '/gestion/connexion'];

function fermeeRecemment() {
  try {
    return Date.now() - Number(localStorage.getItem(CLE_FERMEE) ?? 0) < SEMAINE;
  } catch {
    return false;
  }
}

/**
 * Active le service worker (nécessaire pour installer le site comme une application)
 * et propose « Installer l'application » : en un geste quand le navigateur le permet (Android, ordinateur),
 * avec les étapes à suivre sur iPhone et iPad.
 */
export function EnregistrerSW() {
  const chemin = usePathname();
  const [invite, setInvite] = useState<InviteInstallation | null>(null);
  const [ios, setIos] = useState(false);
  const [fermee, setFermee] = useState(true);
  const [etapes, setEtapes] = useState(false);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    setIos(estIos() && !estInstallee());
    setFermee(fermeeRecemment());
    const garder = (e: Event) => {
      e.preventDefault();
      setInvite(e as InviteInstallation);
    };
    const installee = () => setInvite(null);
    window.addEventListener('beforeinstallprompt', garder);
    window.addEventListener('appinstalled', installee);
    return () => {
      window.removeEventListener('beforeinstallprompt', garder);
      window.removeEventListener('appinstalled', installee);
    };
  }, []);

  const installer = useCallback(async () => {
    if (invite) {
      await invite.prompt();
      setInvite(null);
    } else if (ios) setEtapes(true);
  }, [invite, ios]);

  // Les boutons « Installer l'application » des pages (BoutonInstaller) se montrent et passent par ici.
  const possible = !!invite || ios;
  useEffect(() => {
    document.documentElement.toggleAttribute('data-installable', possible);
    window.addEventListener('installer-app', installer);
    return () => window.removeEventListener('installer-app', installer);
  }, [possible, installer]);

  function fermer() {
    setInvite(null);
    setFermee(true);
    if (ios) {
      try {
        localStorage.setItem(CLE_FERMEE, String(Date.now()));
      } catch {
        // Navigation privée : le bandeau reviendra, rien de grave.
      }
    }
  }

  const gestion = chemin.startsWith('/gestion');
  const bandeauIos = ios && !fermee && PAGES_IOS.includes(chemin);
  return (
    <>
      {(invite || bandeauIos) && !etapes && (
        <div className="installer-app">
          <button type="button" onClick={installer}>📲 Installer l&apos;application</button>
          <button type="button" aria-label="Fermer" className="fermer" onClick={fermer}>×</button>
        </div>
      )}
      {etapes && (
        <EtapesIphone
          nom={gestion ? 'Sylla Gestion' : 'Sylla Ferme'}
          icone={gestion ? '/icones/apple-icone-gestion.png' : '/icones/apple-icone-ferme.png'}
          fermer={() => setEtapes(false)}
        />
      )}
    </>
  );
}
