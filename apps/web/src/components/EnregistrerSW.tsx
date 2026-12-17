'use client';

import { useEffect, useState } from 'react';

type InviteInstallation = Event & { prompt: () => Promise<void> };

/**
 * Active le service worker (nécessaire pour installer le site comme une application)
 * et montre un bouton « Installer l'application » quand le navigateur le permet.
 */
export function EnregistrerSW() {
  const [invite, setInvite] = useState<InviteInstallation | null>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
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

  if (!invite) return null;
  return (
    <div className="installer-app">
      <button
        type="button"
        onClick={async () => {
          await invite.prompt();
          setInvite(null);
        }}
      >
        Installer l&apos;application
      </button>
      <button type="button" aria-label="Fermer" className="fermer" onClick={() => setInvite(null)}>
        ×
      </button>
    </div>
  );
}
