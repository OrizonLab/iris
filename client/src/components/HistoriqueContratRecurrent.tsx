import { useCompanyTimezone } from '../companyTimezoneContext';
import { horodatageEntree, LIBELLES_ACTION, resumeEntree, type EntreeJournalContrat } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Historique d'un contrat récurrent (lot (k), écran K-1a-3) : le journal des saisies du contrat, en ajout seul,
// le plus récent d'abord. Chaque entrée : son action en français, sa date et son heure au fuseau de la société, son
// auteur, son motif et un résumé lisible (champs changés, ligne, contrat de maintenance) ; jamais de JSON brut.
// ---------------------------------------------------------------------------
export function HistoriqueContratRecurrent({ entrees }: { entrees: EntreeJournalContrat[] }) {
  const fuseau = useCompanyTimezone();
  return <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
    <h2 className="font-semibold text-gray-900 m-0">Historique</h2>
    {entrees.length === 0 ? <p className="text-sm text-gray-500 m-0">Aucune entrée.</p> : <ol className="space-y-3 list-none p-0 m-0">
      {entrees.map((e) => (
        <li key={e.id} className="border-l-2 border-blue-200 pl-3 break-words">
          <p className="m-0 text-sm"><span className="font-medium">{LIBELLES_ACTION[e.action] ?? 'Écriture'}</span> · {horodatageEntree(e, fuseau)} · {e.auteurNom}</p>
          {resumeEntree(e).map((ligne, i) => <p key={i} className="m-0 text-sm text-gray-700">{ligne}</p>)}
          {e.motif && <p className="m-0 text-sm text-gray-600">Motif : {e.motif}</p>}
        </li>))}
    </ol>}
  </section>;
}
