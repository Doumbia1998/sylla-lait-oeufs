'use client';

import { useEffect, useRef, useState } from 'react';
import { apiGestion } from '@/lib/api-gestion';
import styles from './assistant.module.css';

type Mode = 'vocal' | 'ecrit' | 'les-deux';
type Message = { id: number; de: 'moi' | 'assistant'; texte: string; vocal: boolean };

const MODES: { id: Mode; label: string }[] = [
  { id: 'vocal', label: 'Vocal' },
  { id: 'ecrit', label: 'Écrit' },
  { id: 'les-deux', label: 'Les deux' },
];

const SUGGESTIONS = [
  { court: 'Ventes du jour', question: 'Combien a été vendu aujourd’hui ?' },
  { court: 'Lait à écouler', question: 'Quel lait dépasse la date limite ?' },
  { court: 'Œufs cassés', question: 'Combien d’œufs cassés cette semaine ?' },
  { court: 'Pertes et marge', question: 'Mes pertes et ma marge ce mois-ci ?' },
  { court: 'Impayés', question: 'Qui me doit encore de l’argent ?' },
  { court: 'Règlements du jour', question: 'Combien d’argent j’ai reçu aujourd’hui ?' },
  { court: 'Livreurs', question: 'Combien les livreurs ont encaissé et versé aujourd’hui ?' },
  { court: 'Fournisseurs', question: 'Combien je dois aux fournisseurs ?' },
  { court: 'Meilleurs clients', question: 'Quels sont mes meilleurs clients ce mois-ci ?' },
  { court: 'Dépenses du mois', question: 'Combien j’ai dépensé ce mois-ci ?' },
];

// Reconnaissance vocale du navigateur (Chrome, Android…). Types minimaux.
type Reco = {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
function creerReco(): Reco | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => Reco; webkitSpeechRecognition?: new () => Reco };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return C ? new C() : null;
}

function lire(texte: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texte);
  u.lang = 'fr-FR';
  const voix = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith('fr'));
  if (voix) u.voice = voix;
  window.speechSynthesis.speak(u);
}

function Vocal({ texte, assistant }: { texte: string; assistant: boolean }) {
  const duree = Math.max(2, Math.round(texte.split(/\s+/).length / 2.6));
  return (
    <button type="button" className={`${styles.vocal} ${assistant ? styles.vocalAssistant : ''}`} onClick={() => lire(texte)} aria-label="Écouter le message">
      <span className={styles.lecture} aria-hidden>▶</span>
      <span className={styles.onde} aria-hidden>
        {Array.from({ length: 22 }, (_, i) => (
          <i key={i} style={{ height: `${6 + ((i * 37) % 17)}px` }} />
        ))}
      </span>
      <span className={styles.duree}>0:{String(duree).padStart(2, '0')}</span>
    </button>
  );
}

export default function Assistant() {
  const [mode, setMode] = useState<Mode>('les-deux');
  const [messages, setMessages] = useState<Message[]>([]);
  const [saisie, setSaisie] = useState('');
  const [attente, setAttente] = useState(false);
  const [ecoute, setEcoute] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const reco = useRef<Reco | null>(null);
  const fin = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    fin.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, attente]);

  async function demander(question: string, vocal: boolean) {
    if (!question.trim() || attente) return;
    setErreur(null);
    setMessages((m) => [...m, { id: Date.now(), de: 'moi', texte: question, vocal }]);
    setSaisie('');
    setAttente(true);
    try {
      const r = await apiGestion<{ reponse: string }>('/assistant', { method: 'POST', body: JSON.stringify({ question }) });
      const avecVoix = modeRef.current !== 'ecrit';
      setMessages((m) => [...m, { id: Date.now() + 1, de: 'assistant', texte: r.reponse, vocal: avecVoix }]);
      if (avecVoix) lire(r.reponse);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setAttente(false);
    }
  }

  function micro() {
    if (ecoute) {
      reco.current?.stop();
      return;
    }
    const r = creerReco();
    if (!r) {
      setErreur('La dictée vocale ne marche pas sur ce navigateur. Utilisez Chrome, ou écrivez votre question.');
      return;
    }
    r.lang = 'fr-FR';
    r.interimResults = false;
    r.onresult = (e) => {
      const texte = Array.from(e.results).map((x) => x[0].transcript).join(' ');
      demander(texte, true);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed') setErreur('Autorisez le micro pour poser une question à la voix.');
    };
    r.onend = () => setEcoute(false);
    reco.current = r;
    setEcoute(true);
    r.start();
  }

  return (
    <div className={styles.page}>
      <header className={styles.entete}>
        <div>
          <h1>Assistant</h1>
          <p className="doux">Posez vos questions sur les ventes, le stock, les pertes et les marges, à l’écrit ou à la voix.</p>
        </div>
        <div className={styles.modes} role="group" aria-label="Type de réponse">
          <span className="doux">Réponse :</span>
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      </header>

      <div className={styles.fil} aria-live="polite">
        {messages.length === 0 && (
          <p className={styles.vide}>Touchez une suggestion, écrivez une question ou appuyez sur le micro pour parler.</p>
        )}
        {messages.map((m) => {
          const assistant = m.de === 'assistant';
          const montrerTexte = !assistant || mode !== 'vocal' || !m.vocal;
          return (
            <div key={m.id} className={`${styles.bulle} ${assistant ? styles.gauche : styles.droite}`}>
              {m.vocal && <Vocal texte={m.texte} assistant={assistant} />}
              {montrerTexte && <p className={m.vocal ? styles.transcription : undefined}>{m.vocal && !assistant ? `« ${m.texte} »` : m.texte}</p>}
            </div>
          );
        })}
        {attente && <div className={`${styles.bulle} ${styles.gauche} ${styles.points}`}><span /><span /><span /></div>}
        <div ref={fin} />
      </div>

      <div className={styles.suggestions}>
        {SUGGESTIONS.map((s) => (
          <button key={s.court} type="button" onClick={() => demander(s.question, false)} disabled={attente}>
            {s.court}
          </button>
        ))}
      </div>

      {erreur && <p className="erreur" role="alert">{erreur}</p>}

      <form className={styles.saisie} onSubmit={(e) => { e.preventDefault(); demander(saisie, false); }}>
        <input value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder={ecoute ? 'Je vous écoute…' : 'Votre question'} aria-label="Votre question" />
        {saisie.trim() ? (
          <button className="bouton" disabled={attente}>Envoyer</button>
        ) : (
          <button type="button" className={`${styles.micro} ${ecoute ? styles.enregistre : ''}`} onClick={micro} aria-label={ecoute ? 'Arrêter et envoyer' : 'Parler'}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" /></svg>
          </button>
        )}
      </form>
      {ecoute && <p className={styles.ecoute}>Je vous écoute… touchez le micro pour envoyer.</p>}
    </div>
  );
}
