import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api';
import { jourDe } from '../lib/contratsRecurrents';
import type { ResiliationAConfirmer } from '../lib/confirmationResiliation';

// ---------------------------------------------------------------------------
// Résiliations à confirmer (lot K-3b-3), en tête du registre des contrats récurrents : résiliations d'un client consommateur ou
// non-professionnel notées sans confirmation en vigueur (GET /api/contrats-recurrents/resiliations-a-confirmer), avec le texte
// d'alerte du serveur et un lien vers la fiche. Rien n'est affiché sans alerte ; une lecture refusée s'affiche telle quelle.
// ---------------------------------------------------------------------------
export function ResiliationsAConfirmer() {
  const [alertes, setAlertes] = useState<ResiliationAConfirmer[]>([]);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const reponse = await apiFetch('/contrats-recurrents/resiliations-a-confirmer');
        const data = await reponse.json().catch(() => null);
        if (!reponse.ok) throw new Error(data?.error || 'Lecture des résiliations à confirmer impossible.');
        if (actif) { setAlertes(Array.isArray(data?.alertes) ? data.alertes as ResiliationAConfirmer[] : []); setErreur(''); }
      } catch (e) {
        if (actif) setErreur(e instanceof Error ? e.message : 'Lecture des résiliations à confirmer impossible.');
      }
    })();
    return () => { actif = false; };
  }, []);

  if (erreur) return <p role="alert" className="text-red-700">{erreur}</p>;
  if (alertes.length === 0) return null;
  return <section aria-labelledby="titre-resiliations-a-confirmer" className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3 min-w-0">
    <h2 id="titre-resiliations-a-confirmer" className="font-semibold text-amber-900 m-0">Résiliations à confirmer ({alertes.length})</h2>
    <ul className="m-0 pl-0 list-none space-y-3">{alertes.map((a) => (
      <li key={a.contratId} className="space-y-1 break-words">
        <p className="m-0 text-sm"><Link to={`/contrats-recurrents/${encodeURIComponent(a.contratId)}`} className="font-medium text-blue-700 hover:underline">{a.libelle}</Link>
          {' '}({a.client.raisonSociale}) : {a.libelleStatut.toLocaleLowerCase('fr-FR')} ; dernier jour du service : {jourDe(a.dateFin)}</p>
        <p role="alert" className="m-0 text-sm text-amber-900">{a.message}</p>
      </li>))}</ul>
  </section>;
}
