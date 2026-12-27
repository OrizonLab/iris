import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { horodatageEntree } from '../lib/contratsRecurrents';
import { changementJournalDevis, type EntreeJournalDevis } from '../lib/statutsDevis';

// ---------------------------------------------------------------------------
// Historique des statuts d'un devis (journal du cycle de vie, réponse de Nelson du 13-12-2026) : chaque changement de
// statut, le plus récent d'abord, avec sa date (JJ-MM-AAAA) et son heure au fuseau de la société, son auteur, le statut
// avant et après en clair et, pour une annulation, son motif. Lu par GET /api/devis/:id/journal-saisies (droit de lecture
// des devis, en session). Depuis le sous-lot I-1c, il montre aussi chaque changement du commercial du devis.
// ---------------------------------------------------------------------------
export default function JournalStatutsDevis({ devisId, numero, version, onFermer }: { devisId: string; numero: string; version: number; onFermer: () => void }) {
  const fuseau = useCompanyTimezone();
  const [entrees, setEntrees] = useState<EntreeJournalDevis[] | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const res = await apiFetch(`/devis/${devisId}/journal-saisies`);
        const corps = await res.json().catch(() => null);
        if (!actif) return;
        if (!res.ok || !Array.isArray(corps)) { setErreur(corps?.error || 'L’historique des statuts n’a pas pu être chargé.'); return; }
        setEntrees(corps as EntreeJournalDevis[]);
      } catch {
        if (actif) setErreur('L’historique des statuts n’a pas pu être chargé.');
      }
    })();
    return () => { actif = false; };
  }, [devisId]);
  const titreId = `historique-statuts-${devisId}`;
  return <section className="border rounded-lg p-4 bg-gray-50" aria-labelledby={titreId}>
    <div className="flex items-center justify-between gap-3">
      <h3 id={titreId} className="font-semibold">Historique des statuts du devis {numero} version {version}</h3>
      <button className="btn border" onClick={onFermer}>Fermer</button>
    </div>
    {erreur
      ? <p role="alert" className="mt-3 text-sm text-red-700">{erreur}</p>
      : entrees === null
        ? <p className="mt-3 text-sm text-gray-500">Chargement…</p>
        : entrees.length === 0
          ? <p className="mt-3 text-sm text-gray-500">Aucun changement de statut.</p>
          : <ol className="mt-3 space-y-2 list-none p-0">{entrees.map(e => <li key={e.id} className="border-l-2 border-blue-200 pl-3 text-sm break-words">
              <span className="font-medium">{changementJournalDevis(e)}</span> · {horodatageEntree(e, fuseau)} · {e.auteurNom}
              {e.motif && <span className="block text-gray-600">Motif : {e.motif}</span>}
            </li>)}</ol>}
  </section>;
}
