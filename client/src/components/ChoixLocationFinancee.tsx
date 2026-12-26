import { useId, useState } from 'react';
import { useLocationsDuFinanceur } from './useLocationsDuFinanceur';
import { AIDE_LOCATION_FACTURE, LIBELLE_LOCATION_FACTURE, LIBELLE_LOCATION, locationLisible, locationsLiables, optionLocationFinancee } from '../lib/financeurs';

// Choix de la location financée d'une facture hors affaire au financeur (lot K-6d-2 ; ./useLocationsDuFinanceur.ts).
// Liste du choix : rien tant que le client n'est le financeur d'aucune location (sauf lien déjà posé). Contrôlée par `valeur`
// et `onChange`, ou libre avec `name` (formulaire du nouveau brouillon, lu par FormData).
export function ChoixLocationFinancee({ clientId, name, valeur, onChange }: {
  clientId: string; name?: string; valeur?: string; onChange?: (valeur: string) => void;
}) {
  const id = useId();
  const { locations, erreur } = useLocationsDuFinanceur(clientId);
  const [interne, setInterne] = useState('');
  const choisie = valeur ?? interne;
  const changer = (v: string) => { if (onChange) onChange(v); else setInterne(v); };
  if (erreur) return <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>;
  if (locations === null) return null;
  const options = locationsLiables(locations, choisie);
  if (!options.length && !choisie) return null;
  return (
    <div className="space-y-1 min-w-0">
      <label htmlFor={`${id}-location`} className="block text-sm font-medium">{LIBELLE_LOCATION_FACTURE}</label>
      <select id={`${id}-location`} name={name} className="form-input w-full" value={choisie} aria-describedby={`${id}-aide`} onChange={(e) => changer(e.target.value)}>
        <option value="">Aucune location</option>
        {choisie && !options.some((c) => c.id === choisie) && <option value={choisie}>Location liée (hors de la liste)</option>}
        {options.map((c) => <option key={c.id} value={c.id}>{optionLocationFinancee(c)}</option>)}
      </select>
      <p id={`${id}-aide`} className="text-sm text-gray-600 m-0">{AIDE_LOCATION_FACTURE}</p>
    </div>
  );
}

// Lien d'une pièce émise ou d'un avoir, en lecture : « Location financée : … » ; rien sans lien.
export function LocationFinanceeLue({ clientId, locationId }: { clientId: string; locationId: string | null | undefined }) {
  const { locations } = useLocationsDuFinanceur(locationId ? clientId : '');
  if (!locationId) return null;
  const location = locations?.find((c) => c.id === locationId);
  return <p className="text-sm m-0"><span className="text-gray-500">{LIBELLE_LOCATION} : </span>{location ? locationLisible(location) : locations === null ? 'Chargement…' : 'Location liée'}</p>;
}
