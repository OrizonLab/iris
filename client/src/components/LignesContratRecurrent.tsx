import { useState } from 'react';
import { apiFetch } from '../api';
import { SaisieLigneContrat } from './SaisieLigneContrat';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import {
  corpsLigne, finDeLigne, jourDe, LIBELLES_NATURE, ligneVide, prixUnitaireLisible, quantiteLisible, tvaLisible,
  type LigneContratRecurrent, type LigneSaisie,
} from '../lib/contratsRecurrents';

const REFUS_MOTIF = `Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`;

// Envoi d'une écriture : renvoie le message du serveur en cas de refus, rien en cas de succès.
async function envoyer(chemin: string, corps: Record<string, unknown>): Promise<string | null> {
  try {
    const reponse = await apiFetch(chemin, { method: 'POST', body: JSON.stringify(corps) });
    if (reponse.ok) return null;
    const data = await reponse.json().catch(() => ({}));
    return data?.error || 'Enregistrement impossible.';
  } catch {
    return 'Impossible de joindre le serveur.';
  }
}

// ---------------------------------------------------------------------------
// Lignes de prix de la fiche d'un contrat récurrent (lot (k), écran K-1a-3) : chaque ligne telle que saisie
// (prix unitaire HT « par mois » ou « par an », jamais multiplié ni converti) ; sur un contrat actif, ajout et
// clôture d'une ligne, chacun avec un motif. On ne réécrit jamais une ligne : un changement de prix se fait en
// clôturant la ligne la veille et en en ajoutant une nouvelle. La date de fin est le dernier jour couvert,
// inclus ; la veille du début retire une ligne saisie par erreur.
// ---------------------------------------------------------------------------
export function LignesContratRecurrent({ contratId, lignes, modifiable, onModifie, aujourdhui, contratAnnule = false }: {
  contratId: string; lignes: LigneContratRecurrent[]; modifiable: boolean; onModifie: () => void; aujourdhui?: string; contratAnnule?: boolean;
}) {
  const [ajout, setAjout] = useState<LigneSaisie | null>(null);
  const [motifAjout, setMotifAjout] = useState('');
  const [cloture, setCloture] = useState<{ ligne: LigneContratRecurrent; dateFin: string; motif: string } | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const base = `/contrats-recurrents/${encodeURIComponent(contratId)}/lignes`;

  const ajouter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ajout) return;
    const motif = motifInterventionValide(motifAjout);
    if (!motif) { setErreur(REFUS_MOTIF); return; }
    setEnvoi(true);
    const refus = await envoyer(base, { ...corpsLigne(ajout), motif });
    setEnvoi(false);
    if (refus) { setErreur(refus); return; }
    setAjout(null); setMotifAjout(''); setErreur(''); onModifie();
  };

  const cloturer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloture) return;
    const motif = motifInterventionValide(cloture.motif);
    if (!motif) { setErreur(REFUS_MOTIF); return; }
    setEnvoi(true);
    const refus = await envoyer(`${base}/${encodeURIComponent(cloture.ligne.id)}/cloture`, { dateFin: cloture.dateFin, motif });
    setEnvoi(false);
    if (refus) { setErreur(refus); return; }
    setCloture(null); setErreur(''); onModifie();
  };

  return <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
    <h2 className="font-semibold text-gray-900 m-0">Lignes de prix</h2>
    {lignes.length === 0 ? <p className="text-sm text-gray-500 m-0">Aucune ligne.</p> : <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-gray-600 border-b">
          <th className="py-2 pr-3">Désignation</th><th className="py-2 pr-3">Nature</th><th className="py-2 pr-3">Quantité</th>
          <th className="py-2 pr-3">Prix unitaire HT</th><th className="py-2 pr-3">TVA</th><th className="py-2 pr-3">Début</th><th className="py-2 pr-3">Fin</th>
          {modifiable && <th className="py-2"><span className="sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{lignes.map((l) => (
          <tr key={l.id} className="border-b last:border-0 align-top">
            <td className="py-2 pr-3">{l.designation}{l.reference && <span className="block text-xs text-gray-500">Réf. {l.reference}</span>}</td>
            <td className="py-2 pr-3">{LIBELLES_NATURE[l.nature]}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{quantiteLisible(l)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{prixUnitaireLisible(l)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{tvaLisible(l.tauxTva)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{jourDe(l.dateDebut)}</td>
            <td className="py-2 pr-3">{finDeLigne(l, { aujourdhui, contratAnnule })}</td>
            {modifiable && <td className="py-2">{!l.dateFin && <button type="button" className="btn btn-secondary" onClick={() => { setCloture({ ligne: l, dateFin: '', motif: '' }); setErreur(''); }}>Clôturer la ligne</button>}</td>}
          </tr>))}</tbody>
      </table>
    </div>}
    {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
    {modifiable && cloture && <form onSubmit={cloturer} className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
      <h3 className="font-medium m-0">Clôturer la ligne « {cloture.ligne.designation} »</h3>
      <p className="text-sm text-gray-600 m-0">La date de fin est le dernier jour couvert, inclus. La veille de la date de début ({jourDe(cloture.ligne.dateDebut)}) retire une ligne saisie par erreur, sans aucun jour couvert.</p>
      <label className="text-sm text-gray-700 block">Date de fin (JJ-MM-AAAA)
        <input required inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={cloture.dateFin} onChange={(e) => setCloture({ ...cloture, dateFin: e.target.value })} />
      </label>
      <label className="text-sm text-gray-700 block">Motif (obligatoire)
        <input className="form-input mt-1" value={cloture.motif} onChange={(e) => setCloture({ ...cloture, motif: e.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Clôture…' : 'Clôturer la ligne'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => setCloture(null)}>Fermer</button>
      </div>
    </form>}
    {modifiable && (ajout
      ? <form onSubmit={ajouter} className="space-y-2">
        <SaisieLigneContrat ligne={ajout} onChange={setAjout} />
        <label className="text-sm text-gray-700 block">Motif de l’ajout (obligatoire)
          <input className="form-input mt-1" value={motifAjout} onChange={(e) => setMotifAjout(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Ajout…' : 'Ajouter la ligne'}</button>
          <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => { setAjout(null); setErreur(''); }}>Fermer</button>
        </div>
      </form>
      : <button type="button" className="btn btn-secondary" onClick={() => { setAjout(ligneVide()); setCloture(null); setErreur(''); }}>Ajouter une ligne</button>)}
  </section>;
}
