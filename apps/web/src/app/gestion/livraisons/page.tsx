'use client';

import { useCallback, useEffect, useState } from 'react';
import { useCompteur, useMiseAJourAuto } from '../Cloche';
import { apiGestion } from '@/lib/api-gestion';
import { fcfa, telephone } from '@/lib/format';

type Livraison = {
  id: number;
  statut: 'a_preparer' | 'en_route' | 'livree' | 'annulee';
  client: { nom: string; telephone: string };
  quartier: string | null;
  adresse: string | null;
  note: string | null;
  modePaiement: string;
  aEncaisserFcfa: number;
  encaisseFcfa: number | null;
  lignes: { quantite: number; nom: string; format: string }[];
};
type Donnees = {
  livreur: { nom: string; type: 'ferme' | 'externe' };
  situation: { courses: number; livrees: number; aEncaisserFcfa: number; encaisseFcfa: number; verseFcfa: number; resteAVerserFcfa: number; fraisGardesFcfa: number };
  livraisons: Livraison[];
};

const whatsapp = (t: string) => `https://wa.me/223${t.replace(/^\+?223/, '')}`;

/** Écran du livreur : ses livraisons du jour et l'argent à remettre. */
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());
const demain = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date(Date.now() + 86400_000));

export default function MesLivraisons() {
  const [jour, setJour] = useState(aujourdhui);
  const { rafraichir } = useCompteur();
  const [d, setD] = useState<Donnees | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nbDemain, setNbDemain] = useState(0);

  const charger = useCallback(() => {
    apiGestion<Donnees>(`/mes-livraisons?jour=${jour}`).then(setD).catch((e) => setErreur(e.message));
    // Les commandes du site sont livrées le lendemain : on annonce celles de demain.
    apiGestion<Donnees>(`/mes-livraisons?jour=${demain()}`)
      .then((x) => setNbDemain(x.livraisons.filter((l) => l.statut !== 'livree' && l.statut !== 'annulee').length))
      .catch(() => {});
  }, [jour]);
  useEffect(() => {
    charger();
    const m = setInterval(charger, 30_000);
    return () => clearInterval(m);
  }, [charger]);
  useMiseAJourAuto(charger);

  async function maj(l: Livraison, statut: 'en_route' | 'livree') {
    let encaisseFcfa: number | undefined;
    if (statut === 'livree') {
      const v = window.prompt(`Montant reçu de ${l.client.nom} (FCFA) :`, String(l.aEncaisserFcfa));
      if (v === null) return;
      encaisseFcfa = Number(v.replace(/\D/g, '') || 0);
    }
    try {
      await apiGestion(`/mes-livraisons/${l.id}`, { method: 'PATCH', body: JSON.stringify({ statut, encaisseFcfa }) });
      charger();
      rafraichir();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    }
  }

  if (!d) return erreur ? <p className="erreur">{erreur}</p> : <p className="doux">Chargement…</p>;
  const s = d.situation;
  return (
    <>
      <h1>Mes livraisons</h1>
      <label style={{ display: 'block', marginBottom: 12 }}>Jour <input type="date" value={jour} onChange={(e) => setJour(e.target.value)} /></label>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {nbDemain > 0 && jour !== demain() && (
        <button className="carte" onClick={() => setJour(demain())} style={{ width: '100%', textAlign: 'left', marginBottom: 12, borderColor: 'var(--bleu)', background: 'var(--bleu-clair)', cursor: 'pointer', font: 'inherit' }}>
          📦 <strong>Demain : {nbDemain} livraison{nbDemain > 1 ? 's' : ''}</strong> déjà attribuée{nbDemain > 1 ? 's' : ''}. Touchez pour voir.
        </button>
      )}
      <div className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 16 }}>
        <div className="carte"><div className="doux">Livrées</div><strong style={{ fontSize: '1.4em' }}>{s.livrees} / {s.courses}</strong></div>
        <div className="carte"><div className="doux">Encaissé</div><strong style={{ fontSize: '1.4em' }}>{fcfa(s.encaisseFcfa)}</strong></div>
        <div className="carte"><div className="doux">À remettre à la ferme</div><strong style={{ fontSize: '1.4em' }}>{fcfa(s.resteAVerserFcfa)}</strong></div>
      </div>
      {d.livraisons.length === 0 && <p className="doux">Aucune livraison attribuée ce jour-là.</p>}
      <div style={{ display: 'grid', gap: 12 }}>
        {d.livraisons.map((l) => (
          <div key={l.id} className="carte" style={{ opacity: l.statut === 'livree' || l.statut === 'annulee' ? 0.65 : 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>N° {l.id} · {l.client.nom}</strong>
              <span className={`pastille ${l.statut === 'livree' ? 'vert' : l.statut === 'annulee' ? 'rouge' : ''}`}>
                {{ a_preparer: 'À livrer', en_route: 'En route', livree: 'Livrée', annulee: 'Annulée' }[l.statut]}
              </span>
            </div>
            <div><a href={`tel:${l.client.telephone}`}>{telephone(l.client.telephone)}</a> · <a href={whatsapp(l.client.telephone)} target="_blank" rel="noreferrer">WhatsApp</a></div>
            <div className="doux">{[l.quartier, l.adresse].filter(Boolean).join(' · ')}</div>
            {l.note && <div><em>« {l.note} »</em></div>}
            <div style={{ margin: '8px 0' }}>{l.lignes.map((x, i) => <div key={i}>{x.quantite} × {x.nom} {x.format}</div>)}</div>
            <div>
              {l.statut === 'livree'
                ? <>Encaissé : <strong>{fcfa(l.encaisseFcfa ?? 0)}</strong></>
                : l.modePaiement === 'credit'
                  ? <>Grand client : <strong>rien à encaisser</strong> (à crédit)</>
                  : <>À encaisser : <strong>{fcfa(l.aEncaisserFcfa)}</strong></>}
            </div>
            {(l.statut === 'a_preparer' || l.statut === 'en_route') && (
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                {l.statut === 'a_preparer' && <button className="bouton clair" onClick={() => maj(l, 'en_route')}>Je pars</button>}
                <button className="bouton vert" onClick={() => maj(l, 'livree')}>✓ Livrée</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
