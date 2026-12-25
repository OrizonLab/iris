import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { SelecteurClient } from './SelecteurClient';
import type { Financeur } from '../lib/financeurs';

// ---------------------------------------------------------------------------
// Financeurs des locations financées (lot K-6b ; référentiel de K-6a, issue #1049, choix par défaut 1 à 4, à confirmer) :
// liste, ajout depuis une fiche client (une société de financement, jamais un particulier : le serveur refuse), désactivation
// et réactivation. Aucun financeur n'est proposé à l'installation. Section de l'écran « Contrats récurrents », ouverte aux
// mêmes comptes (administration et assistante technique) ; chaque geste est journalisé par le serveur. La liste est relue
// après chaque écriture.
// ---------------------------------------------------------------------------
export function Financeurs() {
  const [financeurs, setFinanceurs] = useState<Financeur[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');
  const [ajout, setAjout] = useState(false);
  const [clientId, setClientId] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async () => {
    try {
      const reponse = await apiFetch('/financeurs');
      const data = await reponse.json().catch(() => null);
      if (!reponse.ok) throw new Error(data?.error || 'Lecture des financeurs impossible.');
      setFinanceurs(data as Financeur[]);
      setErreur('');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Lecture des financeurs impossible.');
    } finally {
      setChargement(false);
    }
  }, []);
  useEffect(() => { void charger(); }, [charger]);

  const ecrire = async (chemin: string, methode: 'POST' | 'PATCH', corps: Record<string, unknown>, echec: string) => {
    setEnvoi(true);
    setErreur('');
    try {
      const reponse = await apiFetch(chemin, { method: methode, body: JSON.stringify(corps) });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || echec); return false; }
      await charger();
      return true;
    } catch {
      setErreur('Impossible de joindre le serveur.');
      return false;
    } finally {
      setEnvoi(false);
    }
  };

  const ajouter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId) { setErreur('Choisissez la fiche client du financeur.'); return; }
    if (await ecrire('/financeurs', 'POST', { clientId }, 'Ajout du financeur impossible.')) { setAjout(false); setClientId(''); }
  };

  return <section aria-labelledby="titre-financeurs" className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="titre-financeurs" className="font-semibold text-gray-900 m-0">Financeurs des locations financées</h2>
      {!ajout && <button type="button" className="btn btn-secondary" onClick={() => { setErreur(''); setAjout(true); }}>Ajouter un financeur</button>}
    </div>
    <p className="text-sm text-gray-600 m-0">Sociétés de financement qui achètent le matériel et le louent à vos clients. Chacune est une fiche client, à qui se facture le matériel.</p>
    {ajout && <form onSubmit={ajouter} className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
      <SelecteurClient id="client-financeur" name="clientId" label="Fiche client du financeur" required valeur={clientId} onChange={(c) => setClientId(c?.id ?? '')} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : 'Ajouter le financeur'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => { setAjout(false); setClientId(''); setErreur(''); }}>Fermer</button>
      </div>
    </form>}
    {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
    {chargement ? <p className="text-sm text-gray-500 m-0">Chargement…</p> : financeurs.length === 0
      ? <p className="text-sm text-gray-500 m-0">Aucun financeur.</p>
      : <ul className="divide-y list-none p-0 m-0">{financeurs.map((f) => (
        <li key={f.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between break-words">
          <div className="min-w-0">
            <p className="m-0 font-medium">{f.client.raisonSociale}{!f.client.actif && <span className="text-sm text-gray-500"> (fiche client désactivée)</span>}</p>
            <p className="m-0 text-sm text-gray-500">{f.actif ? 'Actif' : 'Désactivé : ne reçoit plus de nouvelle location'} · {f._count?.contratsRecurrents ?? 0} location{(f._count?.contratsRecurrents ?? 0) > 1 ? 's' : ''}</p>
          </div>
          <button type="button" disabled={envoi} className="btn btn-secondary self-start"
            onClick={() => void ecrire(`/financeurs/${encodeURIComponent(f.id)}`, 'PATCH', { actif: !f.actif }, 'Modification du financeur impossible.')}>
            {f.actif ? 'Désactiver' : 'Réactiver'}
          </button>
        </li>))}</ul>}
  </section>;
}
