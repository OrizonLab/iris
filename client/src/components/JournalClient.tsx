import { useCompanyTimezone } from '../companyTimezoneContext';
import { horodatageEntree } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Journal d'une fiche client (réponse 3 de Nelson du 05-12-2026) : ses désactivations et réactivations, la plus récente
// d'abord, avec leur date (JJ-MM-AAAA) et leur heure au fuseau de la société et leur auteur. Montré aux seuls comptes
// qui gèrent les clients (GET /api/clients/:id/journal-saisies, requireGestionClients).
// ---------------------------------------------------------------------------
export type EntreeJournalClient = { id: string; action: string; auteurNom: string; createdAt: string };

export const LIBELLES_ACTION_CLIENT: Record<string, string> = { DESACTIVATION: 'Désactivation', REACTIVATION: 'Réactivation' };

export function JournalClient({ entrees, erreur }: { entrees: EntreeJournalClient[]; erreur: boolean }) {
  const fuseau = useCompanyTimezone();
  return <section className="bg-white border rounded-xl p-6" aria-labelledby="journal-client">
    <h2 id="journal-client" className="font-bold text-lg">Journal</h2>
    {erreur
      ? <p role="alert" className="mt-3 text-sm text-red-700">Le journal du client n’a pas pu être chargé. Rechargez la page pour réessayer.</p>
      : entrees.length === 0
        ? <p className="mt-3 text-sm text-gray-500">Aucune désactivation ni réactivation de cette fiche.</p>
        : <ol className="mt-3 space-y-2 list-none p-0">{entrees.map(e => <li key={e.id} className="border-l-2 border-blue-200 pl-3 text-sm break-words">
            <span className="font-medium">{LIBELLES_ACTION_CLIENT[e.action] ?? 'Écriture'}</span> · {horodatageEntree(e, fuseau)} · {e.auteurNom}
          </li>)}</ol>}
  </section>;
}
