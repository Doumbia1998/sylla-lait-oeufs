'use client';

import { useEffect, useState } from 'react';
import { jeton, utilisateurConnecte } from '@/lib/api-gestion';

type Props = {
  /** Type d'élément pour l'API : commande, reglement, client, livreur… */
  type: string;
  id: number;
  /** Ce qui est supprimé, pour la question : « la commande n° 12 ». */
  libelle: string;
  /** Appelé après la suppression (pour recharger la liste). */
  apres?: () => void;
  petit?: boolean;
};

/**
 * Bouton « Supprimer » visible seulement par l'administrateur.
 * Demande confirmation ; si l'élément est lié à d'autres données, explique lesquelles
 * et redemande avant de tout supprimer.
 */
export function BoutonSupprimer({ type, id, libelle, apres, petit = true }: Props) {
  const [admin, setAdmin] = useState(false);
  const [enCours, setEnCours] = useState(false);
  useEffect(() => setAdmin(utilisateurConnecte()?.role === 'admin'), []);
  if (!admin) return null;

  async function appel(tout: boolean) {
    const r = await fetch(`/api/suppressions/${type}/${id}${tout ? '?tout=1' : ''}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${jeton() ?? ''}` },
    });
    const corps = (await r.json().catch(() => ({}))) as { message?: string; aConfirmer?: boolean };
    return { ok: r.ok, ...corps };
  }

  async function supprimer() {
    if (!window.confirm(`Supprimer ${libelle} ?\n\nCette action ne peut pas être annulée.`)) return;
    setEnCours(true);
    try {
      let r = await appel(false);
      if (!r.ok && r.aConfirmer) {
        if (!window.confirm(`${r.message}\n\nVoulez-vous vraiment tout supprimer ?`)) return;
        r = await appel(true);
      }
      if (!r.ok) {
        window.alert(r.message ?? 'La suppression a échoué.');
        return;
      }
      apres?.();
      window.dispatchEvent(new Event('sylla:maj'));
    } catch {
      window.alert('La suppression a échoué. Vérifiez la connexion et réessayez.');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <button
      type="button"
      className="bouton-supprimer"
      style={petit ? { padding: '4px 10px', minHeight: 32 } : undefined}
      onClick={supprimer}
      disabled={enCours}
      title={`Supprimer ${libelle}`}
    >
      {enCours ? '…' : '🗑 Supprimer'}
    </button>
  );
}
