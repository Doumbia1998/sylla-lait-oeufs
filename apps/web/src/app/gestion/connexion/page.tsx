'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { enregistrerJeton } from '@/lib/api-gestion';

export default function Connexion() {
  const router = useRouter();
  const [mdp, setMdp] = useState('');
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
      if (!r.ok) throw new Error(corps.message ?? 'Connexion refusée');
      enregistrerJeton(corps.jeton);
      router.replace('/gestion');
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <main className="conteneur" style={{ maxWidth: 420, paddingTop: 80 }}>
      <form className="carte" onSubmit={connecter}>
        <h1>Espace gestion</h1>
        <label htmlFor="mdp">Mot de passe</label>
        <input id="mdp" type="password" required value={mdp} onChange={(e) => setMdp(e.target.value)} autoComplete="current-password" />
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <button className="bouton" style={{ width: '100%', marginTop: 16 }} disabled={envoi}>
          {envoi ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
    </main>
  );
}
