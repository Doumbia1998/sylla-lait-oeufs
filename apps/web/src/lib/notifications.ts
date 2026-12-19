'use client';

import { apiGestion } from './api-gestion';

export type EtatNotifications =
  | 'chargement'
  | 'non-supporte' // navigateur trop ancien
  | 'iphone-a-installer' // iPhone : il faut d'abord ajouter l'application à l'écran d'accueil
  | 'refuse' // la personne a bloqué les notifications
  | 'actif'
  | 'inactif';

function estIphone() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}
function estInstallee() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function cleEnOctets(base64: string) {
  const b = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const brut = atob(b);
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

async function abonnementActuel() {
  const reg = await navigator.serviceWorker.ready;
  return { reg, abo: await reg.pushManager.getSubscription() };
}

export async function etatNotifications(): Promise<EtatNotifications> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return estIphone() && !estInstallee() ? 'iphone-a-installer' : 'non-supporte';
  }
  if (estIphone() && !estInstallee()) return 'iphone-a-installer';
  if (Notification.permission === 'denied') return 'refuse';
  const { abo } = await abonnementActuel();
  return abo && Notification.permission === 'granted' ? 'actif' : 'inactif';
}

/** Demande la permission puis enregistre cet appareil auprès du serveur. */
export async function activerNotifications(): Promise<EtatNotifications> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'refuse' : 'inactif';
  const { cle } = await apiGestion<{ cle: string }>('/notifications/cle');
  const { reg, abo: ancien } = await abonnementActuel();
  const abo =
    ancien ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleEnOctets(cle) }));
  await apiGestion('/notifications/abonnement', { method: 'POST', body: JSON.stringify(abo.toJSON()) });
  return 'actif';
}

export async function desactiverNotifications(): Promise<EtatNotifications> {
  const { abo } = await abonnementActuel();
  if (abo) {
    await apiGestion('/notifications/abonnement', { method: 'DELETE', body: JSON.stringify({ endpoint: abo.endpoint }) }).catch(() => {});
    await abo.unsubscribe();
  }
  return 'inactif';
}

export function envoyerEssai() {
  return apiGestion<{ appareils: number; envoyees: number }>('/notifications/essai', { method: 'POST' });
}

/**
 * Rattache les notifications de cet appareil à la personne connectée maintenant.
 * Sans cela, un téléphone où un livreur s'est connecté une fois continue de recevoir ses livraisons,
 * même quand l'administrateur s'y reconnecte.
 */
export async function rattacherAppareil() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const { abo } = await abonnementActuel();
  if (abo) await apiGestion('/notifications/abonnement', { method: 'POST', body: JSON.stringify(abo.toJSON()) });
}
