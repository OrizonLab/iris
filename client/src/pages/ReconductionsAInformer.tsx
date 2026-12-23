import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api';
import { jourDe } from '../lib/contratsRecurrents';
import { type AlerteReconduction, type LigneReconductionAInformer } from '../lib/reconductionContrat';

// ---------------------------------------------------------------------------
// Reconductions à informer (lot K-3b-2 ; code de la consommation, art. L215-1 ; réponse de Nelson du 22-12-2026, « Oui, liste et
// envoi noté ») : contrats d'un client consommateur ou non-professionnel dont la fenêtre légale d'information est ouverte sans
// envoi conforme noté, et alertes (information manquante ou tardive, options incomplètes). Le serveur calcule tout ; l'envoi se
// note sur la fiche du contrat. Mêmes droits que le registre.
// ---------------------------------------------------------------------------
export default function ReconductionsAInformer() {
  const [aInformer, setAInformer] = useState<LigneReconductionAInformer[]>([]);
  const [alertes, setAlertes] = useState<AlerteReconduction[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const reponse = await apiFetch('/contrats-recurrents/reconductions');
        const data = await reponse.json().catch(() => null);
        if (!actif) return;
        if (!reponse.ok) throw new Error(data?.error || 'Lecture des reconductions à informer impossible.');
        setAInformer((data?.aInformer ?? []) as LigneReconductionAInformer[]);
        setAlertes((data?.alertes ?? []) as AlerteReconduction[]);
      } catch (e) {
        if (actif) setErreur(e instanceof Error ? e.message : 'Lecture des reconductions à informer impossible.');
      } finally {
        if (actif) setChargement(false);
      }
    })();
    return () => { actif = false; };
  }, []);

  const lienContrat = (c: { contratId: string; libelle: string }) =>
    <Link to={`/contrats-recurrents/${encodeURIComponent(c.contratId)}`} className="underline">{c.libelle}</Link>;

  return <div className="space-y-6 min-w-0">
    <div className="space-y-1">
      <Link to="/contrats-recurrents" className="text-sm underline">Contrats récurrents</Link>
      <h1 className="text-2xl font-bold text-gray-900">Reconductions à informer</h1>
      <p className="text-gray-600 m-0">
        Contrats à reconduction tacite d’un client consommateur ou non-professionnel. Le client doit être informé par écrit, de trois
        mois à un mois avant la date limite de non-reconduction, par une lettre nominative ou un courrier électronique dédiés
        (code de la consommation, art. L215-1). Notez chaque envoi sur la fiche du contrat.
      </p>
    </div>
    {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
    {chargement ? <p className="text-gray-500">Chargement…</p> : <>
      <section aria-labelledby="titre-alertes" className="space-y-2">
        <h2 id="titre-alertes" className="text-lg font-semibold text-gray-900 m-0">Alertes</h2>
        {alertes.length === 0 ? <p className="text-sm text-gray-500 m-0">Aucune alerte.</p>
          : <ul className="list-none p-0 m-0 space-y-2">{alertes.map((a) => (
            <li key={`${a.contratId}-${a.dateReconduction ?? 'options'}`} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm break-words">
              <p className="m-0 font-medium">{a.client.raisonSociale} · {lienContrat(a)}</p>
              {a.statut && <p className="m-0 text-red-800">{a.statut}</p>}
              <p className="m-0 text-red-800">{a.message}</p>
            </li>))}</ul>}
      </section>
      <section aria-labelledby="titre-a-informer" className="space-y-2">
        <h2 id="titre-a-informer" className="text-lg font-semibold text-gray-900 m-0">À informer maintenant</h2>
        {aInformer.length === 0 ? <p className="text-sm text-gray-500 m-0">Aucun contrat à informer.</p>
          : <div className="overflow-x-auto rounded-xl border bg-white p-3 shadow-sm">
            <table className="w-full text-sm" aria-label="Reconductions à informer">
              <thead><tr className="text-left text-gray-500 border-b">
                <th className="py-2 pr-3">Client</th><th className="py-2 pr-3">Contrat</th><th className="py-2 pr-3">Reconduction le</th>
                <th className="py-2 pr-3">Date limite de non-reconduction</th><th className="py-2">Informer au plus tard le</th>
              </tr></thead>
              <tbody>{aInformer.map((l) => (
                <tr key={`${l.contratId}-${l.dateReconduction}`} className="border-b last:border-0 align-top">
                  <td className="py-2 pr-3">{l.client.raisonSociale}</td>
                  <td className="py-2 pr-3">{lienContrat(l)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{jourDe(l.dateReconduction)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{jourDe(l.dateLimite)}</td>
                  <td className="py-2 whitespace-nowrap">{jourDe(l.fenetreFin)}</td>
                </tr>))}</tbody>
            </table>
          </div>}
      </section>
    </>}
  </div>;
}
