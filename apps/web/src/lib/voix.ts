'use client';

import { jeton } from './api-gestion';

export type Voix = 'homme1' | 'homme2' | 'femme1' | 'femme2';
export const VOIX: { id: Voix; label: string }[] = [
  { id: 'homme1', label: 'Homme 1' },
  { id: 'homme2', label: 'Homme 2 (grave)' },
  { id: 'femme1', label: 'Femme 1' },
  { id: 'femme2', label: 'Femme 2 (grave)' },
];

const CLE = 'voix-assistant';
/** Voix choisie sur ce téléphone. */
export function voixChoisie(): Voix {
  const v = typeof window === 'undefined' ? null : localStorage.getItem(CLE);
  return VOIX.find((x) => x.id === v)?.id ?? 'homme1';
}
export function choisirVoix(v: Voix) {
  localStorage.setItem(CLE, v);
}

const MORCEAU_MAX = 220;
/** Découpe une réponse en phrases courtes : la première est lue sans attendre toute la réponse. */
export function decouper(texte: string): string[] {
  const morceaux: string[] = [];
  for (const phrase of texte.split(/(?<=[.!?…])\s+|\n+/)) {
    let reste = phrase.trim();
    while (reste.length > MORCEAU_MAX) {
      const debut = reste.slice(0, MORCEAU_MAX);
      const virgule = Math.max(debut.lastIndexOf(', '), debut.lastIndexOf(' : '), debut.lastIndexOf('; '));
      const coupe = virgule > 40 ? virgule + 1 : debut.lastIndexOf(' ') > 0 ? debut.lastIndexOf(' ') : MORCEAU_MAX;
      morceaux.push(reste.slice(0, coupe).trim());
      reste = reste.slice(coupe).trim();
    }
    if (/[\p{L}\p{N}]/u.test(reste)) morceaux.push(reste);
  }
  return morceaux;
}

// 50 ms de silence.
const SILENCE = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA' + 'gICA'.repeat(132) + 'gICA';
let lecteur: HTMLAudioElement | null = null;
let lecture = 0; // chaque nouvelle lecture (ou arrêt) annule la précédente
let annulation: AbortController | null = null;

/** Arrête la voix en cours. */
export function taire() {
  lecture++;
  annulation?.abort();
  lecteur?.pause();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}

/** À appeler pendant un toucher : le téléphone autorise ensuite le son quand la réponse arrive. */
export function preparerSon() {
  taire();
  lecteur ??= new Audio();
  lecteur.src = SILENCE;
  lecteur.play().catch(() => {});
}

/** Voix du téléphone, seulement si celle du serveur ne répond pas. */
function lireAvecTelephone(texte: string) {
  if (!('speechSynthesis' in window)) return;
  // Pour que la voix dise bien « Madame Sylla » et épelle « M B S ».
  const u = new SpeechSynthesisUtterance(texte.replace(/^Mme SYLLA MBS/, 'Madame Sylla M B S'));
  u.lang = 'fr-FR';
  const voix = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith('fr'));
  if (voix) u.voice = voix;
  window.speechSynthesis.speak(u);
}

async function demanderSon(texte: string, voix: Voix, signal: AbortSignal): Promise<Blob> {
  const r = await fetch('/api/assistant/voix', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton() ?? ''}` },
    body: JSON.stringify({ texte, voix }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!r.ok) throw new Error(`Voix indisponible (${r.status})`);
  return r.blob();
}

async function jouer(son: Blob, signal: AbortSignal) {
  const audio = (lecteur ??= new Audio());
  const url = URL.createObjectURL(son);
  try {
    await new Promise<void>((fini, erreur) => {
      audio.onended = () => fini();
      audio.onerror = () => erreur(new Error('Son illisible'));
      signal.addEventListener('abort', () => fini(), { once: true });
      audio.src = url;
      audio.play().catch(erreur);
    });
  } finally {
    audio.onended = audio.onerror = null;
    URL.revokeObjectURL(url);
  }
}

/** Lit un texte à voix haute avec la voix choisie. */
export async function lire(texte: string, voix: Voix = voixChoisie()) {
  taire();
  const moi = lecture;
  const { signal } = (annulation = new AbortController());
  const morceaux = decouper(texte);
  const demande = (i: number) => {
    if (i >= morceaux.length) return null;
    const p = demanderSon(morceaux[i], voix, signal);
    p.catch(() => {}); // l'erreur est traitée quand vient le tour de ce morceau
    return p;
  };
  let suivant = demande(0);
  for (let i = 0; i < morceaux.length; i++) {
    try {
      const son = await suivant!;
      if (moi !== lecture) return;
      suivant = demande(i + 1); // préparé pendant que ce morceau est lu
      await jouer(son, signal);
      if (moi !== lecture) return;
    } catch (e) {
      if (moi !== lecture) return;
      // Son bloqué par le téléphone (page ouverte sans toucher) : le bouton ▶ reste disponible.
      if (e instanceof DOMException && e.name === 'NotAllowedError') return taire();
      return lireAvecTelephone(morceaux.slice(i).join(' '));
    }
  }
}
