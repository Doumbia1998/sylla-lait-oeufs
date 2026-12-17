'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { enregistrerJeton } from '@/lib/api-gestion';

export default function Connexion() {
  const router = useRouter();
  const [mdp, setMdp] = useState('');
  const [voir, setVoir] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function connecter(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch('/api/auth/connexion', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ motDePasse: mdp }),
      });
      const corps = await r.json();
      if (!r.ok) throw new Error(r.status === 401 ? 'Mot de passe incorrect.' : (corps.message ?? 'Connexion refusée'));
      enregistrerJeton(corps.jeton);
      router.replace('/gestion');
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <main className="conteneur" style={{ maxWidth: 420, paddingTop: 56 }}>
      <form className="carte" onSubmit={connecter}>
        <div style={{ textAlign: 'center', marginBottom: 8 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icones/icone-gestion-192.png" alt="Sylla Ferme" width={88} height={88} />
        </div>
        <h1 style={{ textAlign: 'center' }}>Espace gestion</h1>
        <p className="doux" style={{ textAlign: 'center', marginTop: 0 }}>
          Réservé à l&apos;équipe Sylla Ferme : commandes, stock, pertes et assistant.
        </p>
        <label htmlFor="mdp">Mot de passe</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            id="mdp"
            type={voir ? 'text' : 'password'}
            required
            value={mdp}
            onChange={(e) => setMdp(e.target.value)}
            autoComplete="current-password"
            style={{ flex: 1 }}
          />
          <button type="button" className="bouton clair" onClick={() => setVoir(!voir)}>
            {voir ? 'Cacher' : 'Voir'}
          </button>
        </div>
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <button className="bouton" style={{ width: '100%', marginTop: 16 }} disabled={envoi}>
          {envoi ? 'Connexion…' : 'Se connecter'}
        </button>
        <p className="doux" style={{ textAlign: 'center', marginBottom: 0 }}>
          <Link href="/">← Retour au site</Link>
        </p>
      </form>
    </main>
  );
}
