import { useCompanyTimezone } from '../companyTimezoneContext';
import { horodatageEntree } from '../lib/contratsRecurrents';
import { changementPaysFacturation, changementsIdentiteClient } from '../lib/identiteClient';

// ---------------------------------------------------------------------------
// Journal d'une fiche client (réponse 3 de Nelson du 05-12-2026, puis lots FE-1c et FE-2a-1) : ses désactivations, ses
// réactivations, les changements de son identité fiscale et du pays de son site de facturation (#801), la plus récente
// d'abord, avec leur date (JJ-MM-AAAA) et leur heure au fuseau de la société et leur auteur ; un changement d'identité
// fiscale détaille chaque donnée changée, avant et après, le type et le pays en clair ; un changement du pays du site de
// facturation, le site retenu avant et après et son pays en clair. Montré aux seuls comptes qui gèrent les clients
// (GET /api/clients/:id/journal-saisies, requireGestionClients).
// ---------------------------------------------------------------------------
export type EntreeJournalClient = { id: string; action: string; auteurNom: string; createdAt: string; avant?: unknown; apres?: unknown };

export const LIBELLES_ACTION_CLIENT: Record<string, string> = {
  DESACTIVATION: 'Désactivation',
  REACTIVATION: 'Réactivation',
  MODIFICATION_IDENTITE_FISCALE: 'Modification de l’identité fiscale',
  // Lot FE-2a-1, #801 (choix par défaut, à confirmer).
  CHANGEMENT_PAYS_FACTURATION: 'Pays de facturation changé',
};

export function JournalClient({ entrees, erreur, sites = [] }: { entrees: EntreeJournalClient[]; erreur: boolean; sites?: ReadonlyArray<{ id: string; nom: string }> }) {
  const fuseau = useCompanyTimezone();
  return <section className="bg-white border rounded-xl p-6" aria-labelledby="journal-client">
    <h2 id="journal-client" className="font-bold text-lg">Journal</h2>
    {erreur
      ? <p role="alert" className="mt-3 text-sm text-red-700">Le journal du client n’a pas pu être chargé. Rechargez la page pour réessayer.</p>
      : entrees.length === 0
        ? <p className="mt-3 text-sm text-gray-500">Aucune désactivation, réactivation ni modification de l’identité fiscale de cette fiche.</p>
        : <ol className="mt-3 space-y-2 list-none p-0">{entrees.map(e => <li key={e.id} className="border-l-2 border-blue-200 pl-3 text-sm break-words">
            <span className="font-medium">{LIBELLES_ACTION_CLIENT[e.action] ?? 'Écriture'}</span> · {horodatageEntree(e, fuseau)} · {e.auteurNom}
            {e.action === 'MODIFICATION_IDENTITE_FISCALE' && changementsIdentiteClient(e.avant, e.apres, sites).map(ligne => <span key={ligne} className="block text-gray-600">{ligne}</span>)}
            {e.action === 'CHANGEMENT_PAYS_FACTURATION' && <span className="block text-gray-600">{changementPaysFacturation(e.avant, e.apres, sites)}</span>}
          </li>)}</ol>}
  </section>;
}
