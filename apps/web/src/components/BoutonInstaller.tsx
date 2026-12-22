'use client';

/** Bouton « Installer l'application » dans une page. Caché tant que l'appareil ne le permet pas (voir EnregistrerSW). */
export function BoutonInstaller() {
  return (
    <button type="button" className="bouton clair bouton-installer" onClick={() => window.dispatchEvent(new Event('installer-app'))}>
      📲 Installer l&apos;application
    </button>
  );
}
