'use client';

import { useEffect, useRef, useState } from 'react';
import { apiGestion, jeton } from '@/lib/api-gestion';
import { choisirVoix, lire, preparerSon, taire, VOIX, Voix, voixChoisie } from '@/lib/voix';
import { ApercuPdf } from '@/components/ApercuPdf';
import styles from './assistant.module.css';

type Mode = 'vocal' | 'ecrit' | 'les-deux' | 'pdf';
type RapportLie = { type: string; du: string; au: string };
type Reponse = { reponse: string; rapport?: RapportLie };
type Message = { id: number; de: 'moi' | 'assistant'; texte: string; vocal: boolean; rapport?: RapportLie };

const MODES: { id: Mode; label: string }[] = [
  { id: 'ecrit', label: 'Texte' },
  { id: 'vocal', label: 'Vocal' },
  { id: 'les-deux', label: 'Les deux' },
  { id: 'pdf', label: 'PDF' },
];

const NOMS_RAPPORTS: Record<string, string> = {
  ventes: 'des ventes',
  reglements: 'des règlements',
  impayes: 'des impayés',
  livreurs: 'des livreurs',
  marges: 'des marges',
  clients: 'des clients',
  depenses: 'des dépenses',
  stock: 'du stock',
};

const dateFr = (j: string) => j.split('-').reverse().join('/');
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());
const decaler = (j: string, n: number) => {
  const d = new Date(`${j}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

type Choix = 'auto' | 'jour' | 'hier' | 'semaine' | 'mois' | 'autre';
const PERIODES: { id: Choix; label: string }[] = [
  { id: 'auto', label: 'Selon la question' },
  { id: 'jour', label: 'Aujourd’hui' },
  { id: 'hier', label: 'Hier' },
  { id: 'semaine', label: '7 jours' },
  { id: 'mois', label: 'Ce mois' },
  { id: 'autre', label: 'Choisir les dates' },
];

const SUGGESTIONS = [
  { court: '☀️ Résumé du matin', question: 'Résumé du matin' },
  { court: 'Stock restant', question: 'Quel est le stock restant par produit ?' },
  { court: 'Impayés en retard', question: 'Quels impayés sont en retard ?' },
  { court: 'Ventes du jour', question: 'Combien a été vendu aujourd’hui ?' },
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
  const [voix, setVoix] = useState<Voix>('homme1');
  const [choix, setChoix] = useState<Choix>('auto');
  const [du, setDu] = useState(aujourdhui);
  const [au, setAu] = useState(aujourdhui);
  const [apercu, setApercu] = useState<{ blob: Blob; rapport: RapportLie } | null>(null);
  const [pdfEnCours, setPdfEnCours] = useState<number | null>(null);
  const [copie, setCopie] = useState<number | null>(null);

  /** Dates envoyées avec la question (rien = l'assistant lit la période dans la question). */
  function periode(): { du?: string; au?: string } {
    const j = aujourdhui();
    if (choix === 'jour') return { du: j, au: j };
    if (choix === 'hier') return { du: decaler(j, -1), au: decaler(j, -1) };
    if (choix === 'semaine') return { du: decaler(j, -6), au: j };
    if (choix === 'mois') return { du: `${j.slice(0, 7)}-01`, au: j };
    if (choix === 'autre') return du <= au ? { du, au } : { du: au, au: du };
    return {};
  }

  const nomPdf = (r: RapportLie) => `sylla-ferme_${r.type}_${r.du}${r.au !== r.du ? `_au_${r.au}` : ''}.pdf`;

  async function ouvrirPdf(r: RapportLie, id: number) {
    setPdfEnCours(id);
    setErreur(null);
    try {
      const res = await fetch(`/api/rapports/${r.type}/pdf?du=${r.du}&au=${r.au}`, { headers: { authorization: `Bearer ${jeton() ?? ''}` } });
      if (!res.ok) throw new Error('Le PDF n’a pas pu être préparé. Réessayez.');
      setApercu({ blob: await res.blob(), rapport: r });
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setPdfEnCours(null);
    }
  }

  function enregistrer(blob: Blob, nom: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nom;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function partager(blob: Blob, nom: string) {
    const fichier = new File([blob], nom, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [fichier] })) await navigator.share({ files: [fichier], title: 'Rapport Sylla Ferme' });
    else enregistrer(blob, nom);
  }

  async function copier(texte: string, id: number) {
    try {
      await navigator.clipboard.writeText(texte);
      setCopie(id);
      setTimeout(() => setCopie(null), 1500);
    } catch {
      /* presse-papiers indisponible */
    }
  }

  function recevoir(r: Reponse) {
    const m = modeRef.current;
    const avecVoix = m === 'vocal' || m === 'les-deux';
    const id = Date.now() + 1;
    setMessages((l) => [...l, { id, de: 'assistant', texte: r.reponse, vocal: avecVoix, rapport: r.rapport }]);
    if (avecVoix) lire(r.reponse);
    if (m === 'pdf' && r.rapport) void ouvrirPdf(r.rapport, id);
  }

  // Voix choisie sur ce téléphone ; la lecture s'arrête quand on quitte l'écran.
  useEffect(() => {
    setVoix(voixChoisie());
    return taire;
  }, []);

  function changerVoix(v: Voix) {
    setVoix(v);
    choisirVoix(v);
    void lire('Mme SYLLA MBS ! Voici ma voix. Je vous donne les ventes, le stock et les impayés.', v);
  }

  // Ouvert depuis la notification du matin : on affiche le résumé tout de suite.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('resume') !== '1') return;
    setAttente(true);
    apiGestion<Reponse>('/assistant/resume')
      .then(recevoir)
      .catch((e) => setErreur(e instanceof Error ? e.message : 'Erreur'))
      .finally(() => setAttente(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fin.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, attente]);

  async function demander(question: string, vocal: boolean) {
    if (!question.trim() || attente) return;
    if (!vocal) preparerSon(); // au micro, le son est déjà préparé par le toucher
    setErreur(null);
    setMessages((m) => [...m, { id: Date.now(), de: 'moi', texte: question, vocal }]);
    setSaisie('');
    setAttente(true);
    try {
      const r = await apiGestion<Reponse>('/assistant', { method: 'POST', body: JSON.stringify({ question, ...periode() }) });
      recevoir(r);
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
    preparerSon();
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
          <p className="doux">Posez vos questions sur les ventes, le stock, les impayés, les dépenses… La réponse peut être en texte, en vocal ou en PDF.</p>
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

      <div className={styles.periode} role="group" aria-label="Période">
        <span className="doux">Période :</span>
        {PERIODES.map((p) => (
          <button key={p.id} type="button" aria-pressed={choix === p.id} onClick={() => setChoix(p.id)}>
            {p.label}
          </button>
        ))}
        {choix === 'autre' && (
          <span className={styles.dates}>
            <label>
              Du <input type="date" value={du} max={aujourdhui()} onChange={(e) => setDu(e.target.value)} />
            </label>
            <label>
              au <input type="date" value={au} max={aujourdhui()} onChange={(e) => setAu(e.target.value)} />
            </label>
          </span>
        )}
      </div>

      {(mode === 'vocal' || mode === 'les-deux') && (
        <div className={styles.periode} role="group" aria-label="Voix de l’assistant">
          <span className="doux">Voix :</span>
          {VOIX.map((v) => (
            <button key={v.id} type="button" aria-pressed={voix === v.id} onClick={() => changerVoix(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      )}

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
              {assistant && (
                <div className={styles.actions}>
                  {m.rapport && (
                    <button type="button" onClick={() => ouvrirPdf(m.rapport!, m.id)} disabled={pdfEnCours === m.id}>
                      {pdfEnCours === m.id ? 'Préparation…' : `📄 Rapport ${NOMS_RAPPORTS[m.rapport.type] ?? ''} en PDF`}
                    </button>
                  )}
                  {!m.vocal && (
                    <button type="button" onClick={() => lire(m.texte)}>
                      🔊 Écouter
                    </button>
                  )}
                  <button type="button" onClick={() => copier(m.texte, m.id)}>
                    {copie === m.id ? '✓ Copié' : '📋 Copier'}
                  </button>
                </div>
              )}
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
      {apercu && (
        <ApercuPdf
          pdf={apercu.blob}
          titre={`Rapport ${NOMS_RAPPORTS[apercu.rapport.type] ?? ''} · ${apercu.rapport.du === apercu.rapport.au ? dateFr(apercu.rapport.du) : `${dateFr(apercu.rapport.du)} au ${dateFr(apercu.rapport.au)}`}`}
          onFermer={() => setApercu(null)}
          onTelecharger={() => enregistrer(apercu.blob, nomPdf(apercu.rapport))}
          onPartager={typeof navigator !== 'undefined' && 'share' in navigator ? () => partager(apercu.blob, nomPdf(apercu.rapport)) : undefined}
        />
      )}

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
