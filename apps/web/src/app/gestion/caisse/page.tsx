'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { MODES_REGLEMENT } from '@/lib/compte';
import { fcfa } from '@/lib/format';
import { useMiseAJourAuto } from '../Cloche';
import { aujourdhui, BoutonsPdf, periodeRaccourci, Rapport, VueRapport } from '../rapports/VueRapport';
import styles from '../rapports/rapports.module.css';
import css from './caisse.module.css';
import { Client, FicheClient, FicheFournisseur, Fournisseur, ListeComptes } from './Comptes';

type Operation = 'client' | 'fournisseur' | 'depense';

const OPERATIONS: { id: Operation; label: string; aide: string }[] = [
  { id: 'client', label: '⬇ Encaisser un client', aide: 'Argent reçu (entrée)' },
  { id: 'fournisseur', label: '⬆ Payer un fournisseur', aide: 'Argent donné (sortie)' },
  { id: 'depense', label: '⬆ Dépense', aide: 'Charbon, courant, salaires… (sortie)' },
];
const PERIODES = [
  { id: 'jour', label: 'Caisse du jour' },
  { id: 'hier', label: 'Hier' },
  { id: 'semaine', label: 'Cette semaine' },
  { id: 'mois', label: 'Caisse du mois' },
  { id: 'annee', label: 'Caisse de l’année' },
] as const;

const vide = { montant: '', mode: 'especes', jour: aujourdhui(), reference: '', note: '', categorie: 'charbon', beneficiaire: '' };

/** Caisse : encaisser les clients, payer les fournisseurs, noter les dépenses, et voir le résultat de la période. */
export default function PageCaisse() {
  return (
    <Suspense fallback={null}>
      <Caisse />
    </Suspense>
  );
}

function Caisse() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const [du, setDu] = useState(aujourdhui);
  const [au, setAu] = useState(aujourdhui);
  const [rapport, setRapport] = useState<Rapport | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [operation, setOperation] = useState<Operation>('client');
  const [clients, setClients] = useState<Client[]>([]);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [categories, setCategories] = useState<Record<string, string>>({});
  const [qui, setQui] = useState('');
  const [f, setF] = useState(vide);
  const [envoi, setEnvoi] = useState(false);
  const [version, setVersion] = useState(0);

  const charger = useCallback(() => {
    if (!admin) return;
    apiGestion<Rapport>(`/rapports/caisse?du=${du}&au=${au}`).then(setRapport).catch((e) => setErreur(e.message));
  }, [admin, du, au]);
  const chargerComptes = useCallback(() => {
    if (!admin) return;
    apiGestion<Client[]>('/grands-clients').then(setClients).catch(() => {});
    apiGestion<Fournisseur[]>('/fournisseurs').then((l) => setFournisseurs(l.filter((x) => x.actif))).catch(() => {});
  }, [admin]);
  useEffect(charger, [charger]);
  useEffect(chargerComptes, [chargerComptes]);
  useEffect(() => {
    if (admin) apiGestion<Record<string, string>>('/depenses/categories').then(setCategories).catch(() => {});
  }, [admin]);
  useMiseAJourAuto(charger);
  // Liens directs du menu : /gestion/caisse?op=client ou ?op=fournisseur
  const params = useSearchParams();
  useEffect(() => {
    const o = params.get('op');
    if (o === 'client' || o === 'fournisseur' || o === 'depense') {
      setOperation(o);
      setQui('');
      setMessage(null);
    }
  }, [params]);

  function choisirPeriode(p: (typeof PERIODES)[number]['id']) {
    const [d, a] = periodeRaccourci(p);
    setDu(d);
    setAu(a);
  }

  function choisir(id: string) {
    setQui(id);
    setF({ ...vide, jour: f.jour, categorie: f.categorie });
    setMessage(null);
    setErreur(null);
  }

  function changerOperation(o: Operation) {
    setOperation(o);
    setQui('');
    setF({ ...vide, jour: f.jour });
    setMessage(null);
    setErreur(null);
  }

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setMessage(null);
    const montantFcfa = Number(f.montant);
    if (!montantFcfa) return setErreur('Indiquez le montant.');
    setEnvoi(true);
    try {
      if (operation === 'client') {
        const c = clients.find((x) => String(x.id) === qui);
        if (!c) throw new Error('Choisissez le client.');
        await apiGestion(`/grands-clients/${c.id}/reglements`, {
          method: 'POST',
          body: JSON.stringify({ montantFcfa, mode: f.mode, recuLe: f.jour, reference: f.reference || undefined, note: f.note || undefined }),
        });
        setMessage(`Règlement de ${fcfa(montantFcfa)} reçu de ${c.nom}, entré dans la caisse.`);
      } else if (operation === 'fournisseur') {
        const x = fournisseurs.find((y) => String(y.id) === qui);
        if (!x) throw new Error('Choisissez le fournisseur.');
        await apiGestion(`/fournisseurs/${x.id}/paiements`, {
          method: 'POST',
          body: JSON.stringify({ montantFcfa, mode: f.mode, payeLe: f.jour, reference: f.reference || undefined, note: f.note || undefined }),
        });
        setMessage(`Paiement de ${fcfa(montantFcfa)} à ${x.nom}, sorti de la caisse.`);
      } else {
        await apiGestion('/depenses', {
          method: 'POST',
          body: JSON.stringify({ jour: f.jour, categorie: f.categorie, montantFcfa, mode: f.mode, beneficiaire: f.beneficiaire || undefined, description: f.note || undefined }),
        });
        setMessage(`Dépense de ${fcfa(montantFcfa)} (${(categories[f.categorie] ?? f.categorie).split(' (')[0]}) sortie de la caisse.`);
      }
      setF({ ...vide, jour: f.jour, categorie: f.categorie });
      setVersion((v) => v + 1);
      charger();
      chargerComptes();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setEnvoi(false);
    }
  }

  if (admin === null) return null;
  if (!admin)
    return (
      <>
        <h1>Caisse</h1>
        <p className="doux carte">La caisse est réservée aux administrateurs.</p>
      </>
    );

  const client = operation === 'client' ? clients.find((x) => String(x.id) === qui) : undefined;
  const fournisseur = operation === 'fournisseur' ? fournisseurs.find((x) => String(x.id) === qui) : undefined;
  const nomFichier = `sylla-ferme_caisse_${du}${au !== du ? `_au_${au}` : ''}.pdf`;

  return (
    <>
      <h1>Caisse</h1>
      <p className="doux">
        Ce qui est entré (règlements des clients, ventes payées, argent remis par les livreurs, apports du bailleur), ce qui est sorti (fournisseurs, dépenses, remboursements au bailleur) et le résultat.
      </p>

      <form className="carte" onSubmit={enregistrer} style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>Que voulez-vous faire ?</h2>
        <div className={styles.onglets} role="tablist" style={{ marginBottom: 0 }}>
          {OPERATIONS.map((o) => (
            <button key={o.id} type="button" role="tab" aria-selected={operation === o.id} onClick={() => changerOperation(o.id)}>
              <strong>{o.label}</strong>
              <span>{o.aide}</span>
            </button>
          ))}
        </div>

        {operation === 'client' && !client && (
          <ListeComptes
            type="client"
            lignes={clients.map((c) => ({ id: c.id, nom: c.nom, telephone: c.telephone, paye: c.situation.totalReglementsFcfa, reste: c.situation.soldeFcfa, retard: c.situation.enRetard }))}
            onChoisir={(id) => choisir(String(id))}
          />
        )}
        {operation === 'fournisseur' && !fournisseur && (
          <ListeComptes
            type="fournisseur"
            lignes={fournisseurs.map((x) => ({ id: x.id, nom: x.nom, telephone: x.telephone, paye: x.situation.payeFcfa, reste: x.situation.resteAPayerFcfa }))}
            onChoisir={(id) => choisir(String(id))}
          />
        )}
        {(client || fournisseur) && (
          <div className={css.choisi}>
            <h2>{operation === 'client' ? 'Client' : 'Fournisseur'} : {(client ?? fournisseur)!.nom}</h2>
            <button type="button" className="bouton clair" onClick={() => choisir('')}>← Choisir un autre nom</button>
          </div>
        )}
        {client && <FicheClient client={client} version={version} />}
        {fournisseur && <FicheFournisseur fournisseur={fournisseur} version={version} />}
        {operation === 'depense' && (
          <label>Pour quoi
            <select value={f.categorie} onChange={(e) => setF({ ...f, categorie: e.target.value })}>
              {Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        )}
        {(operation === 'depense' || client || fournisseur) && (<>
        {client && <h3 style={{ margin: '6px 0 0' }}>Encaisser un paiement de {client.nom}</h3>}
        {fournisseur && <h3 style={{ margin: '6px 0 0' }}>Payer {fournisseur.nom}</h3>}
        {client && client.situation.soldeFcfa > 0 && (
          <p className="doux" style={{ margin: 0 }}>
            Il reste {fcfa(client.situation.soldeFcfa)} à payer.{' '}
            <button type="button" className="lien" onClick={() => setF({ ...f, montant: String(client.situation.soldeFcfa) })}>Tout encaisser</button>
          </p>
        )}
        {fournisseur && fournisseur.situation.resteAPayerFcfa > 0 && (
          <p className="doux" style={{ margin: 0 }}>
            Il reste {fcfa(fournisseur.situation.resteAPayerFcfa)} à payer.{' '}
            <button type="button" className="lien" onClick={() => setF({ ...f, montant: String(fournisseur.situation.resteAPayerFcfa) })}>Tout payer</button>
          </p>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label style={{ flex: '1 1 140px' }}>Montant (FCFA)
            <input inputMode="numeric" required value={f.montant} onChange={(e) => setF({ ...f, montant: e.target.value.replace(/\D/g, '') })} placeholder="ex. 25000" />
          </label>
          <label style={{ flex: '1 1 140px' }}>Date
            <input type="date" required value={f.jour} max={aujourdhui()} onChange={(e) => setF({ ...f, jour: e.target.value })} />
          </label>
          <label style={{ flex: '1 1 140px' }}>{operation === 'client' ? 'Reçu en' : 'Payé en'}
            <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
              {MODES_REGLEMENT.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {operation === 'depense' ? (
            <label style={{ flex: '1 1 160px' }}>À qui (facultatif)
              <input value={f.beneficiaire} onChange={(e) => setF({ ...f, beneficiaire: e.target.value })} placeholder="ex. vendeur de charbon, EDM" />
            </label>
          ) : (
            <label style={{ flex: '1 1 160px' }}>Référence (facultatif)
              <input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="N° de chèque, de transaction…" />
            </label>
          )}
          <label style={{ flex: '2 1 200px' }}>Détail (facultatif)
            <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </label>
        </div>
        <div>
          <button className={operation === 'client' ? 'bouton vert' : 'bouton'} disabled={envoi}>
            {envoi ? 'Enregistrement…' : operation === 'client' ? 'Encaisser' : operation === 'fournisseur' ? 'Payer le fournisseur' : 'Enregistrer la dépense'}
          </button>
        </div>
        </>)}
        {message && <p role="status" style={{ margin: 0 }}>✓ {message}</p>}
        <p className="doux" style={{ margin: 0, fontSize: '0.9em' }}>
          L&apos;argent des livreurs entre dans la caisse quand vous touchez « Versement reçu » dans <Link href="/gestion/livreurs">Livreurs</Link>. Les commandes payées s&apos;enregistrent dans <Link href="/gestion/commandes">Commandes</Link>. L&apos;argent du bailleur (apports et remboursements) se note dans <Link href="/gestion/investissements">Investissements</Link>.
        </p>
      </form>

      <div className={`carte ${styles.filtres}`}>
        <div className={styles.raccourcis}>
          {PERIODES.map((p) => <button key={p.id} type="button" onClick={() => choisirPeriode(p.id)}>{p.label}</button>)}
        </div>
        <div className={styles.dates}>
          <label>Du
            <input type="date" value={du} max={au} onChange={(e) => e.target.value && setDu(e.target.value)} />
          </label>
          <label>Au
            <input type="date" value={au} min={du} onChange={(e) => e.target.value && setAu(e.target.value)} />
          </label>
        </div>
        <BoutonsPdf chemin="/rapports/caisse" du={du} au={au} nomFichier={nomFichier} rapport={rapport} onErreur={setErreur} />
      </div>

      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      {rapport && <VueRapport rapport={rapport} />}
    </>
  );
}
