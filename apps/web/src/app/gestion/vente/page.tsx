'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGestion, utilisateurConnecte } from '@/lib/api-gestion';
import { dateFr } from '@/lib/compte';
import { fcfa, telephone } from '@/lib/format';
import type { Produit } from '@/lib/types';
import { BoutonModifier, Champ } from '../BoutonModifier';
import { BoutonSupprimer } from '../BoutonSupprimer';
import { trouves } from '../caisse/Comptes';
import comptes from '../caisse/caisse.module.css';
import { useMiseAJourAuto } from '../Cloche';
import { ChoixQuartier, Zone } from './ChoixQuartier';
import css from './vente.module.css';

type Client = { id: number; nom: string; telephone: string; quartier: string | null; grandClient: boolean; doitFcfa: number; creditDisponibleFcfa: number | null; livraisonGratuiteDes: number | null };
type Livreur = { id: number; nom: string; actif: boolean; type: 'ferme' | 'externe' };
type Paiement = 'especes' | 'orange_money' | 'moov_money' | 'wave' | 'plus_tard';
type Vente = {
  id: number;
  client: string;
  telephone: string;
  totalFcfa: number;
  fraisLivraisonFcfa: number;
  zoneId: number | null;
  quartierLivre: string | null;
  aRecevoirFcfa: number;
  modePaiement: string;
  statutPaiement: 'en_attente' | 'paye';
  jour: string;
  payeLe: string | null;
  creeLe: string;
  par: string | null;
  livreurId: number | null;
  livreur: string | null;
  factureUrl: string;
  whatsappUrl: string | null;
  lignes: { id: number; nom: string; format: string; quantite: number; prixUnitaireFcfa: number }[];
};
type Stock = { produitId: number; disponible: number; reserve: number; expire: number };
type Liste = { jour: string; ventes: Vente[]; impayees: Vente[] };

const MODES = [
  { id: 'especes', label: 'Espèces' },
  { id: 'orange_money', label: 'Orange Money' },
  { id: 'moov_money', label: 'Moov Money' },
  { id: 'wave', label: 'Wave' },
] as const;
const nomMode = (m: string) => MODES.find((x) => x.id === m)?.label ?? m;
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Bamako' }).format(new Date());
const heure = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Bamako', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const chiffres = (v: string) => v.replace(/\D/g, '');
/** 8 chiffres, sans +223 ni espaces. */
const numero = (v: string) => v.replace(/[\s.-]/g, '').replace(/^\+223/, '');

function champsVente(v: Vente, livreurs: Livreur[], zones: Zone[]): Champ[] {
  return [
    { nom: 'clientNom', label: 'Nom du client', genre: 'texte', valeur: v.client, requis: true },
    {
      nom: 'lignes',
      label: 'Produits',
      genre: 'lignes',
      valeur: v.lignes.map((l) => ({ id: l.id, libelle: `${l.nom} ${l.format}`, quantite: l.quantite, prixUnitaireFcfa: l.prixUnitaireFcfa })),
      quantitesBloquees: true,
      aide: 'Seuls les prix peuvent changer. Pour changer les quantités, supprimez la vente et refaites-la : les produits reviennent en stock.',
    },
    ...(v.statutPaiement === 'paye'
      ? [{ nom: 'modePaiement', label: 'Payé en', genre: 'choix', valeur: v.modePaiement, options: MODES.map((m) => ({ valeur: m.id, label: m.label })) } as Champ]
      : []),
    ...(livreurs.length
      ? [{
          nom: 'livreurId',
          label: 'Livreur',
          genre: 'choix',
          valeur: v.livreurId,
          options: [{ valeur: null, label: 'Sans livreur' }, ...livreurs.filter((l) => l.actif || l.id === v.livreurId).map((l) => ({ valeur: l.id, label: l.nom }))],
        } as Champ]
      : []),
    ...(zones.length
      ? [{
          nom: 'zoneId',
          label: 'Quartier de livraison',
          genre: 'choix',
          valeur: v.zoneId,
          options: [{ valeur: null, label: 'Pas de livraison' }, ...zones.filter((z) => z.actif || z.id === v.zoneId).map((z) => ({ valeur: z.id, label: `${z.nom} (${fcfa(z.fraisFcfa)})` }))],
        } as Champ]
      : []),
    { nom: 'fraisLivraisonFcfa', label: 'Frais de livraison (FCFA)', genre: 'montant', valeur: v.fraisLivraisonFcfa, aide: 'Changer de quartier met ses frais.' },
  ];
}

/** Vente sur place : qui achète, quels produits, comment il paie. */
export default function PageVente() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  const [produits, setProduits] = useState<Produit[] | null>(null);
  const [stock, setStock] = useState<Map<number, Stock> | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [livreurs, setLivreurs] = useState<Livreur[]>([]);
  const [livreurId, setLivreurId] = useState<number | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneId, setZoneId] = useState<number | null>(null);
  const [divers, setDivers] = useState(true);
  const [nom, setNom] = useState('');
  const [tel, setTel] = useState('');
  const [clientId, setClientId] = useState<number | null>(null);
  const [cherche, setCherche] = useState('');
  const [quantites, setQuantites] = useState<Record<number, number>>({});
  const [prix, setPrix] = useState<Record<number, string>>({});
  const [paiement, setPaiement] = useState<Paiement>('especes');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<{ texte: string; factureUrl?: string; whatsappUrl?: string | null } | null>(null);
  const [envoyer, setEnvoyer] = useState(true);
  const [jour, setJour] = useState(aujourdhui);
  const [liste, setListe] = useState<Liste | null>(null);
  const haut = useRef<HTMLHeadingElement>(null);

  const charger = useCallback(() => {
    apiGestion<Produit[]>('/produits').then(setProduits).catch((e) => setErreur(e.message));
    apiGestion<Stock[]>('/ventes/stock').then((l) => setStock(new Map(l.map((s) => [s.produitId, s])))).catch((e) => setErreur(e.message));
    apiGestion<Client[]>('/ventes/clients').then(setClients).catch(() => {});
    apiGestion<Livreur[]>('/livreurs').then(setLivreurs).catch(() => {});
    apiGestion<Zone[]>('/zones/toutes').then(setZones).catch(() => {});
    apiGestion<Liste>(`/ventes?date=${jour}`).then(setListe).catch(() => {});
  }, [jour]);
  useEffect(charger, [charger]);
  useMiseAJourAuto(charger);

  const client = divers ? undefined : clients.find((c) => c.id === clientId);
  const dejaConnu = divers && numero(tel).length === 8 ? clients.find((c) => numero(c.telephone) === numero(tel)) : undefined;
  const compte = client ?? dejaConnu;

  const prixDe = (p: Produit) => (prix[p.id] ? Number(prix[p.id]) : p.prixFcfa);
  const panier = (produits ?? []).filter((p) => (quantites[p.id] ?? 0) > 0);
  const total = panier.reduce((s, p) => s + quantites[p.id] * (prixDe(p) ?? 0), 0);
  /** Quantité que l'on peut vendre. null = pas encore connue. */
  const dispoDe = (p: Produit) => (stock ? (stock.get(p.id)?.disponible ?? 0) : null);
  const depasse = (p: Produit) => (quantites[p.id] ?? 0) > (dispoDe(p) ?? Infinity);
  const manques = panier.filter(depasse);
  const unites = panier.reduce((s, p) => s + quantites[p.id], 0);

  const zone = zones.find((z) => z.id === zoneId);
  const livraisonOfferte = compte?.livraisonGratuiteDes != null && unites >= compte.livraisonGratuiteDes;
  const frais = zone && !livraisonOfferte ? zone.fraisFcfa : 0;
  const livreurExterne = livreurs.find((l) => l.id === livreurId)?.type === 'externe';

  function mettre(p: Produit, q: number) {
    // Une quantité trop grande reste affichée avec une alerte, et la vente est bloquée.
    setQuantites({ ...quantites, [p.id]: Math.max(0, Math.min(q, 5000)) });
    setFait(null);
    setErreur(null);
  }

  async function vendre(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setFait(null);
    if (!panier.length) return setErreur('Choisissez au moins un produit avec le bouton +.');
    if (manques.length) return setErreur(`Stock insuffisant pour ${manques.map((p) => `« ${p.nom} ${p.format} »`).join(', ')}. Baissez la quantité.`);
    if (!divers && !client) return setErreur('Choisissez le client dans la liste.');
    const sansPrix = panier.find((p) => !prixDe(p));
    if (sansPrix) return setErreur(`Mettez le prix de « ${sansPrix.nom} ${sansPrix.format} ».`);
    if (divers && paiement === 'plus_tard' && (!nom.trim() || !tel.trim())) return setErreur('Pour payer plus tard, mettez le nom et le numéro du client.');
    setEnvoi(true);
    try {
      const r = await apiGestion<{ id: number; totalFcfa: number; fraisLivraisonFcfa: number; client: string; factureUrl: string; whatsappUrl: string | null }>('/ventes', {
        method: 'POST',
        body: JSON.stringify({
          clientId: client?.id,
          divers: divers ? { nom, telephone: tel } : undefined,
          lignes: panier.map((p) => ({ produitId: p.id, quantite: quantites[p.id], prixUnitaireFcfa: prix[p.id] ? Number(prix[p.id]) : undefined })),
          paiement,
          livreurId: livreurId ?? undefined,
          zoneId: zoneId ?? undefined,
        }),
      });
      setFait({
        texte: `✓ Vente n° ${r.id} enregistrée : ${r.client}, ${fcfa(r.totalFcfa + r.fraisLivraisonFcfa)}${r.fraisLivraisonFcfa ? ` (dont livraison ${fcfa(r.fraisLivraisonFcfa)})` : ''}, ${paiement === 'plus_tard' ? 'à payer plus tard' : `payé en ${nomMode(paiement)}`}.`,
        factureUrl: r.factureUrl,
        whatsappUrl: r.whatsappUrl,
      });
      // WhatsApp s'ouvre sur la conversation du client, facture prête. Si le téléphone bloque l'ouverture, le bouton vert reste.
      if (envoyer && r.whatsappUrl) window.open(r.whatsappUrl, '_blank');
      setNom('');
      setTel('');
      setClientId(null);
      setCherche('');
      setQuantites({});
      setPrix({});
      setPaiement('especes');
      setLivreurId(null);
      setZoneId(null);
      haut.current?.scrollIntoView({ behavior: 'smooth' });
      if (jour !== aujourdhui()) setJour(aujourdhui());
      else charger();
    } catch (e) {
      // Coupure du réseau : la vente est peut-être passée, on le dit pour éviter un double.
      const coupure = e instanceof TypeError;
      setErreur(coupure ? 'La connexion a été coupée. Regardez dans « Ventes du jour », en bas, si la vente y est déjà avant de recommencer.' : e instanceof Error ? e.message : 'Erreur');
      charger();
    } finally {
      setEnvoi(false);
    }
  }

  async function encaisser(v: Vente, mode: string) {
    if (!confirm(`${v.client} a payé ${fcfa(v.aRecevoirFcfa)} en ${nomMode(mode)} ?`)) return;
    setErreur(null);
    try {
      await apiGestion(`/ventes/${v.id}/payer`, { method: 'POST', body: JSON.stringify({ mode }) });
      setFait({ texte: `✓ ${fcfa(v.aRecevoirFcfa)} reçus de ${v.client} pour la vente n° ${v.id}.` });
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Erreur');
    }
    charger();
  }

  const carteVente = (v: Vente, avecDate: boolean) => (
    <li key={v.id} className={css.vente}>
      <div className={css.haut}>
        <span>
          <strong>{v.client}</strong>
          {v.telephone && <> · <a href={`tel:${v.telephone}`}>{telephone(v.telephone)}</a></>}
          <br />
          <span className="doux">N° {v.id} · {avecDate ? `${dateFr(v.jour)} à ` : ''}{heure(v.creeLe)}{v.par ? ` · ${v.par}` : ''}{v.livreur ? ` · Livreur : ${v.livreur}` : ''}</span>
        </span>
        <strong style={{ whiteSpace: 'nowrap' }}>{fcfa(v.totalFcfa + v.fraisLivraisonFcfa)}</strong>
      </div>
      <div>{v.lignes.map((l) => `${l.quantite} × ${l.nom} ${l.format}`).join(', ')}</div>
      {(v.quartierLivre || v.fraisLivraisonFcfa > 0) && <div className="doux">Livraison{v.quartierLivre ? ` à ${v.quartierLivre}` : ''} : {v.fraisLivraisonFcfa ? fcfa(v.fraisLivraisonFcfa) : 'offerte'}</div>}
      <div className={css.actions}>
        {v.modePaiement === 'credit' ? (
          <span className="pastille">Sur son compte</span>
        ) : v.statutPaiement === 'paye' ? (
          <span className="pastille vert">Payé · {nomMode(v.modePaiement)}{v.payeLe && v.payeLe !== v.jour ? ` le ${dateFr(v.payeLe)}` : ''}</span>
        ) : (
          <>
            <span className="pastille rouge">Pas encore payé</span>
            <select value="" aria-label={`Encaisser la vente ${v.id}`} onChange={(e) => e.target.value && encaisser(v, e.target.value)}>
              <option value="">Il a payé en…</option>
              {MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </>
        )}
        {v.whatsappUrl && <a className={css.lienFacture} href={v.whatsappUrl} target="_blank" rel="noreferrer">WhatsApp</a>}
        <a className={css.lienFacture} href={v.factureUrl} target="_blank" rel="noreferrer">🧾 Facture</a>
        <BoutonModifier type="commande" id={v.id} libelle={`la vente n° ${v.id}`} champs={champsVente(v, livreurs, zones)} apres={charger} />
        <BoutonSupprimer type="commande" id={v.id} libelle={`la vente n° ${v.id} de ${v.client}`} apres={charger} />
      </div>
    </li>
  );

  const totalJour = (liste?.ventes ?? []).reduce((s, v) => s + v.totalFcfa + v.fraisLivraisonFcfa, 0);
  const fraisJour = (liste?.ventes ?? []).reduce((s, v) => s + v.fraisLivraisonFcfa, 0);

  return (
    <>
      <h1 ref={haut} style={{ scrollMarginTop: 80 }}>Vente</h1>
      {fait && (
        <div role="status" className={css.fait}>
          {fait.texte}
          {fait.factureUrl && (
            <div className={css.actions} style={{ marginTop: 10 }}>
              {fait.whatsappUrl && <a className="bouton vert" href={fait.whatsappUrl} target="_blank" rel="noreferrer">Envoyer la facture sur WhatsApp</a>}
              <a className="bouton clair" href={fait.factureUrl} target="_blank" rel="noreferrer">Voir la facture</a>
            </div>
          )}
        </div>
      )}

      <form onSubmit={vendre}>
        <section className={`carte ${css.etape}`}>
          <h2>1. Le client</h2>
          <div className={css.choix}>
            <button type="button" aria-pressed={divers} onClick={() => setDivers(true)}>Client divers</button>
            <button type="button" aria-pressed={!divers} onClick={() => setDivers(false)}>Client enregistré</button>
          </div>
          {divers ? (
            <>
              <div className={css.deux}>
                <label>Nom
                  <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="ex. Awa" autoComplete="off" />
                </label>
                <label>Numéro
                  <input inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="Ex. 74 74 57 58" autoComplete="off" />
                </label>
              </div>
              {dejaConnu ? (
                <p className="doux" style={{ margin: 0 }}>Ce numéro est déjà enregistré au nom de <strong>{dejaConnu.nom}</strong> : la vente ira sur cette fiche.{nom.trim() && ' La facture portera le nom que vous avez mis.'}</p>
              ) : (
                <p className="doux" style={{ margin: 0, fontSize: '0.9em' }}>Avec un numéro, le client est enregistré pour la prochaine fois. Sinon, laissez vide.</p>
              )}
            </>
          ) : client ? (
            <div className={css.choisi}>
              <span>
                <strong>{client.nom}</strong> · {telephone(client.telephone)}
                {client.doitFcfa > 0 && <><br />Doit déjà {fcfa(client.doitFcfa)}</>}
              </span>
              <button type="button" className="bouton clair" onClick={() => setClientId(null)}>Changer</button>
            </div>
          ) : (
            <>
              <input type="search" value={cherche} onChange={(e) => setCherche(e.target.value)} placeholder="🔍 Nom ou numéro…" aria-label="Chercher un client" autoComplete="off" />
              {trouves(clients, cherche).length === 0 ? (
                <p className="doux" style={{ margin: 0 }}>Aucun client trouvé. Vendez-lui en « Client divers » avec son nom et son numéro : il sera enregistré.</p>
              ) : (
                <ul className={comptes.comptes} style={{ maxHeight: 280 }}>
                  {trouves(clients, cherche).slice(0, 50).map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => setClientId(c.id)}>
                        <span className={comptes.nom}>
                          <strong>{c.nom}</strong>
                          <small>{telephone(c.telephone)}{c.quartier ? ` · ${c.quartier}` : ''}</small>
                        </span>
                        {c.grandClient && <span className="pastille">Grand client</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section className={`carte ${css.etape}`}>
          <h2>2. Les produits</h2>
          {produits === null ? <p className="doux">Chargement…</p> : (
            <ul className={css.produits}>
              {produits.map((p) => {
                const q = quantites[p.id] ?? 0;
                const dispo = dispoDe(p);
                const fini = dispo === 0;
                const trop = depasse(p);
                const s = stock?.get(p.id);
                const bloque = fini || (!p.prixFcfa && !admin);
                return (
                  <li key={p.id} className={`${css.produit} ${trop ? css.trop : q > 0 ? css.pris : ''} ${bloque && !q ? css.fini : ''}`}>
                    <div className={css.ligne}>
                      <span className={css.infos}>
                        <strong>{p.nom}</strong>
                        <span>{p.format}</span>
                        <small>
                          {p.prixFcfa ? fcfa(p.prixFcfa) : 'Prix pas encore fixé'}
                        </small>
                        {dispo !== null && <span className={`${css.stock} ${fini ? css.vide : ''}`}>{fini ? 'Épuisé : 0 en stock' : `Stock : ${dispo}`}</span>}
                        {!!s?.reserve && <small>{s.reserve} réservé{s.reserve > 1 ? 's' : ''} pour les commandes</small>}
                        {!!s?.expire && <small>{s.expire} périmé{s.expire > 1 ? 's' : ''}, pas à vendre</small>}
                      </span>
                      <span className={css.quantite}>
                        <button type="button" onClick={() => mettre(p, q - 1)} disabled={q === 0} aria-label={`Enlever ${p.nom} ${p.format}`}>−</button>
                        <input inputMode="numeric" value={q || ''} placeholder="0" disabled={bloque && !q} aria-invalid={trop} aria-label={`Quantité de ${p.nom} ${p.format}`} onChange={(e) => mettre(p, Number(chiffres(e.target.value)))} />
                        <button type="button" onClick={() => mettre(p, q + 1)} disabled={bloque || (dispo !== null && q >= dispo)} aria-label={`Ajouter ${p.nom} ${p.format}`}>+</button>
                      </span>
                    </div>
                    {trop && <p className={css.alerteStock} role="alert">⚠️ Stock insuffisant : vous avez mis {q}, il reste {dispo}.</p>}
                    {q > 0 && (
                      <div className={css.prix}>
                        {admin ? (
                          <label>Prix
                            <input inputMode="numeric" value={prix[p.id] ?? ''} placeholder={p.prixFcfa ? String(p.prixFcfa) : 'à mettre'} onChange={(e) => setPrix({ ...prix, [p.id]: chiffres(e.target.value) })} />
                          </label>
                        ) : <span />}
                        <strong>{fcfa(q * (prixDe(p) ?? 0))}</strong>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={`carte ${css.etape}`}>
          <h2>3. Le paiement et la livraison</h2>
          <div className={css.choix}>
            {MODES.map((m) => <button key={m.id} type="button" aria-pressed={paiement === m.id} onClick={() => setPaiement(m.id)}>{m.label}</button>)}
            <button type="button" className={css.tard} aria-pressed={paiement === 'plus_tard'} onClick={() => setPaiement('plus_tard')}>Paie plus tard</button>
          </div>
          {paiement === 'plus_tard' && (
            <p className="doux" style={{ margin: 0 }}>
              {compte?.grandClient
                ? `La vente s'ajoute au compte de ${compte.nom}.${compte.creditDisponibleFcfa != null ? ` Crédit encore disponible : ${fcfa(Math.max(0, compte.creditDisponibleFcfa))}.` : ''}`
                : 'La vente sera dans les impayés. Il faut le nom et le numéro du client.'}
            </p>
          )}
          {livreurs.some((l) => l.actif) ? (
            <label style={{ margin: 0 }}>Livreur (facultatif)
              <select value={livreurId ?? ''} onChange={(e) => setLivreurId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Sans livreur</option>
                {livreurs.filter((l) => l.actif).map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
              </select>
            </label>
          ) : (
            <p className="doux" style={{ margin: 0, fontSize: '0.9em' }}>Pour écrire le nom du livreur sur la facture, ajoutez-le d&apos;abord dans <Link href="/gestion/livreurs">Livreurs</Link>.</p>
          )}
          {zones.some((z) => z.actif) ? (
            <ChoixQuartier zones={zones.filter((z) => z.actif)} choisi={zoneId} choisir={(id) => { setZoneId(id); setFait(null); }} />
          ) : (
            <p className="doux" style={{ margin: 0, fontSize: '0.9em' }}>Pour ajouter des frais de livraison, mettez d&apos;abord les quartiers et leurs frais dans <Link href="/gestion/livreurs">Livreurs</Link>.</p>
          )}
          {zone && livraisonOfferte && <p className="doux" style={{ margin: 0 }}>Livraison offerte à {compte?.nom} dès {compte?.livraisonGratuiteDes} articles.</p>}
          {frais > 0 && livreurExterne && <p className="doux" style={{ margin: 0 }}>Ce livreur est externe : il garde les {fcfa(frais)} de livraison. Ils sont sur la facture, mais pas dans votre caisse.</p>}
          {frais > 0 && paiement === 'plus_tard' && compte?.grandClient && <p className="doux" style={{ margin: 0 }}>Seuls les produits vont sur son compte. Les {fcfa(frais)} de livraison sont payés à la réception.</p>}
          {(divers ? numero(tel) : client) && (
            <label style={{ display: 'flex', gap: 10, alignItems: 'center', margin: 0, fontWeight: 400 }}>
              <input type="checkbox" checked={envoyer} onChange={(e) => setEnvoyer(e.target.checked)} style={{ width: 22, minHeight: 22, flex: 'none' }} />
              Envoyer la facture au client sur WhatsApp
            </label>
          )}
          {erreur && <p className={`erreur ${css.rate}`} role="alert">{erreur}</p>}
        </section>

        <div className={`${css.total} ${manques.length ? css.totalBloque : ''}`}>
          <span>
            <strong>{fcfa(panier.length ? total + frais : 0)}</strong>
            <small>{unites ? `${unites} article${unites > 1 ? 's' : ''}${zone ? ` · produits ${fcfa(total)} + livraison ${frais ? fcfa(frais) : 'offerte'}` : ''}` : 'Aucun produit choisi'}</small>
            {manques.length > 0 ? (
              <small className={css.stockBas}>⚠️ Stock insuffisant : {manques.map((p) => `${p.nom} ${p.format}, il reste ${dispoDe(p)}`).join(' ; ')}</small>
            ) : stock && panier.length > 0 && (
              <small className={css.stockBas}>{panier.length > 2 ? `Stock suffisant pour les ${panier.length} produits` : `Disponible : ${panier.map((p) => `${dispoDe(p)} ${p.nom} ${p.format}`).join(' · ')}`}</small>
            )}
          </span>
          <button className="bouton vert" disabled={envoi || !panier.length || manques.length > 0}>{envoi ? 'Un instant…' : 'Vendre'}</button>
        </div>
      </form>

      {liste && liste.impayees.length > 0 && (
        <section style={{ marginTop: 26 }}>
          <h2>Ventes pas encore payées ({liste.impayees.length})</h2>
          <ul className={css.ventes}>{liste.impayees.map((v) => carteVente(v, true))}</ul>
        </section>
      )}

      <section style={{ marginTop: 26, display: 'grid', gap: 10 }}>
        <div className={css.enteteListe}>
          <div>
            <h2>{jour === aujourdhui() ? 'Ventes du jour' : `Ventes du ${dateFr(jour)}`}</h2>
            <span><strong>{liste?.ventes.length ?? 0}</strong> vente{(liste?.ventes.length ?? 0) > 1 ? 's' : ''} · <strong>{fcfa(totalJour)}</strong>{fraisJour > 0 && ` (dont livraison ${fcfa(fraisJour)})`}</span>
          </div>
          <input type="date" aria-label="Jour des ventes" value={jour} max={aujourdhui()} onChange={(e) => e.target.value && setJour(e.target.value)} />
        </div>
        {liste && liste.ventes.length === 0 ? <p className="doux carte" style={{ margin: 0 }}>Aucune vente ce jour.</p> : <ul className={css.ventes}>{liste?.ventes.map((v) => carteVente(v, false))}</ul>}
      </section>
    </>
  );
}
