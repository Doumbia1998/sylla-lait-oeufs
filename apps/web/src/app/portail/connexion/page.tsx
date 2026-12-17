'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { enregistrerJetonPortail } from '@/lib/api-portail';
import { ENTREPRISE } from '@/lib/entreprise';

export default function ConnexionPortail() {
  const router = useRouter();
  const [identifiant, setIdentifiant] = useState('');
  const [mdp, setMdp] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function connecter(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch('/api/portail/connexion', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifiant, motDePasse: mdp }),
      });
      const corps = await r.json();
      if (!r.ok) throw new Error(r.status === 401 ? 'Identifiant ou mot de passe incorrect.' : (corps.message ?? 'Connexion refusée'));
      enregistrerJetonPortail(corps.jeton);
      router.replace('/portail');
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
          <img src="/icones/icone-ferme-192.png" alt="Sylla Ferme" width={88} height={88} />
        </div>
        <h1 style={{ textAlign: 'center' }}>Espace grand client</h1>
        <p className="doux" style={{ textAlign: 'center', marginTop: 0 }}>Commandez, suivez vos livraisons et votre compte.</p>
        <label htmlFor="identifiant">Identifiant</label>
        <input id="identifiant" required value={identifiant} onChange={(e) => setIdentifiant(e.target.value)}
          autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <label htmlFor="mdp" style={{ marginTop: 12, display: 'block' }}>Mot de passe</label>
        <input id="mdp" type="password" required value={mdp} onChange={(e) => setMdp(e.target.value)} autoComplete="current-password" />
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <button className="bouton" style={{ width: '100%', marginTop: 16 }} disabled={envoi}>{envoi ? 'Connexion…' : 'Se connecter'}</button>
        <p className="doux" style={{ fontSize: '0.9em' }}>
          Pas encore de compte ? Demandez-le sur WhatsApp au {ENTREPRISE.whatsapp[0]}.
        </p>
        <p className="doux" style={{ textAlign: 'center', marginBottom: 0 }}><Link href="/">← Retour au site</Link></p>
      </form>
    </main>
  );
}
