'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { dateFr, MODES_REGLEMENT } from '@/lib/compte';
import { fcfa } from '@/lib/format';
import { DetailFournisseur, TableLivraisons } from '@/lib/fournisseurs';

function quitter() {
  localStorage.removeItem('jeton-fournisseur');
  window.location.href = '/fournisseur/connexion';
}

/** Portail du fournisseur : ses livraisons, ce qui est vendu, ce que la ferme lui doit, ses paiements. */
export default function PortailFournisseur() {
  const router = useRouter();
  const [d, setD] = useState<DetailFournisseur | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    const jeton = localStorage.getItem('jeton-fournisseur');
    if (!jeton) {
      router.replace('/fournisseur/connexion');
      return;
    }
    fetch('/api/portail-fournisseur/compte', { headers: { authorization: `Bearer ${jeton}` } })
      .then(async (r) => {
        if (r.status === 401) return quitter();
        if (!r.ok) throw new Error(`Erreur ${r.status}`);
        setD(await r.json());
      })
      .catch((e) => setErreur(e.message));
  }, [router]);

  if (!d) return <main className="conteneur" style={{ paddingTop: 40 }}>{erreur ? <p className="erreur">{erreur}</p> : <p className="doux">Chargement…</p>}</main>;
  const s = d.situation;
  return (
    <main className="conteneur" style={{ paddingTop: 20, paddingBottom: 40, maxWidth: 960 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icones/marque.svg" alt="" width={40} height={40} style={{ borderRadius: 10 }} />
          <div><strong>Sylla Ferme</strong><br /><span className="doux">Espace fournisseur · {d.fournisseur.nom}</span></div>
        </div>
        <button className="bouton clair" onClick={quitter}>Se déconnecter</button>
      </header>

      <section className="grille" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', margin: '16px 0' }}>
        <div className="carte"><div className="doux">Sylla Ferme vous doit</div><div style={{ fontSize: '1.6em', fontWeight: 700 }}>{fcfa(Math.max(0, s.resteAPayerFcfa))}</div><div className="doux">pour les produits déjà vendus</div></div>
        <div className="carte"><div className="doux">Encore en stock</div><div style={{ fontSize: '1.3em', fontWeight: 700 }}>{fcfa(s.enStockFcfa)}</div><div className="doux">dû une fois vendu</div></div>
        <div className="carte"><div className="doux">Déjà payé</div><div style={{ fontSize: '1.3em', fontWeight: 700 }}>{fcfa(s.payeFcfa)}</div></div>
      </section>

      <section className="carte" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Mes livraisons</h2>
        <TableLivraisons livraisons={d.livraisons} />
      </section>

      <section className="carte" style={{ overflowX: 'auto' }}>
        <h2 style={{ marginTop: 0 }}>Mes paiements</h2>
        {d.paiements.length === 0 ? <p className="doux">Aucun paiement pour l&apos;instant.</p> : (
          <table>
            <tbody>
              {d.paiements.map((p) => (
                <tr key={p.id}><td>{dateFr(p.payeLe)}</td><td>{MODES_REGLEMENT.find((m) => m.id === p.mode)?.label}{p.reference ? ` (${p.reference})` : ''}</td><td><strong>{fcfa(p.montantFcfa)}</strong></td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
