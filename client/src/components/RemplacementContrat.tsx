import { useId, useState } from 'react';
import { apiFetch } from '../api';
import { DialogueMotif } from './DialogueMotif';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import {
  AIDE_REMPLACEMENT, LIBELLE_REMPLACEMENT, optionRemplacable, TEXTE_REMPLACEMENT_FIGE, texteContratRemplace,
} from '../lib/remplacementContrat';
import type { ContratRecurrent } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Contrat remplacé, sur la fiche d'un abonnement ou d'une location financée (lot (i), sous-lot I-4b-2b ; lib/remplacementContrat.ts).
// Désignation et retrait, chacun avec un motif (PATCH /api/contrats-recurrents/:id/remplacement, mêmes droits que le registre). La
// liste est celle que rend la fiche (contrats annulés comptés pour le même commercial, remplacés par aucun autre) ; le serveur
// contrôle tout. Rien ne s'affiche sur un contrat qui ne désigne aucun contrat et n'a aucun contrat désignable. Un contrat terminé
// ou annulé ne se modifie plus : la désignation s'y lit seulement (l'annulation d'un contrat pas encore compté la retire d'office).
// ---------------------------------------------------------------------------

const url = (contrat: ContratRecurrent) => `/contrats-recurrents/${encodeURIComponent(contrat.id)}/remplacement`;

function Designer({ contrat, onFait, onFermer }: { contrat: ContratRecurrent; onFait: () => void; onFermer: () => void }) {
  const id = useId();
  const possibles = contrat.remplacementsPossibles ?? [];
  const [remplaceContratId, setRemplaceContratId] = useState('');
  const [motif, setMotif] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remplaceContratId) { setErreur('Choisissez le contrat remplacé.'); return; }
    const motifValide = motifInterventionValide(motif);
    if (!motifValide) {
      setErreur(`Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`);
      return;
    }
    setErreur('');
    setEnvoi(true);
    try {
      const reponse = await apiFetch(url(contrat), { method: 'PATCH', body: JSON.stringify({ remplaceContratId, motif: motifValide }) });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || 'Désignation du contrat remplacé impossible.'); return; }
      onFait();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form aria-label="Désigner le contrat remplacé" onSubmit={enregistrer} noValidate className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3 min-w-0">
      <h3 className="font-semibold m-0">Désigner le contrat remplacé</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-contrat`} className="text-sm text-gray-700">{LIBELLE_REMPLACEMENT}
          <select id={`${id}-contrat`} className="form-input mt-1" value={remplaceContratId} onChange={(e) => setRemplaceContratId(e.target.value)}>
            <option value="">Choisir…</option>
            {possibles.map((c) => <option key={c.id} value={c.id}>{optionRemplacable(c)}</option>)}
          </select>
        </label>
        <label htmlFor={`${id}-motif`} className="text-sm text-gray-700">Motif (obligatoire)
          <input id={`${id}-motif`} className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)}
            placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
        </label>
      </div>
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : 'Désigner ce contrat'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
    </form>
  );
}

export function RemplacementContrat({ contrat, onModifie }: { contrat: ContratRecurrent; onModifie: () => void }) {
  const [designation, setDesignation] = useState(false);
  const [retrait, setRetrait] = useState(false);
  const remplace = contrat.remplacement ?? null;
  const possibles = contrat.remplacementsPossibles ?? [];
  if (!remplace && !possibles.length) return null;
  const fige = Boolean(contrat.commissionCompteeMois);
  const actif = contrat.statut === 'ACTIF';
  return (
    <div aria-labelledby="titre-remplacement" className="space-y-2">
      <h2 id="titre-remplacement" className="text-base font-semibold m-0">{LIBELLE_REMPLACEMENT}</h2>
      {remplace
        ? <p className="text-sm m-0">{texteContratRemplace(remplace)}</p>
        : <p className="text-sm text-gray-600 m-0">{AIDE_REMPLACEMENT}</p>}
      {remplace && fige && <p className="text-sm text-gray-600 m-0">{TEXTE_REMPLACEMENT_FIGE}</p>}
      {!designation && <div className="flex flex-wrap gap-2">
        {!remplace && <button type="button" className="btn btn-secondary" onClick={() => setDesignation(true)}>Désigner le contrat remplacé</button>}
        {remplace && !fige && actif && <button type="button" className="btn btn-secondary" onClick={() => setRetrait(true)}>Retirer la désignation</button>}
      </div>}
      {designation && !remplace && <Designer contrat={contrat} onFermer={() => setDesignation(false)} onFait={() => { setDesignation(false); onModifie(); }} />}
      {retrait && remplace && <DialogueMotif
        titre="Retirer la désignation du contrat remplacé"
        aide={`Ce contrat ne désignera plus ${remplace.libelle} : sa commission sera comptée entière, sans déduire celle déjà comptée pour le contrat annulé.`}
        libelleConfirmer="Retirer la désignation" libelleEnvoi="Enregistrement…" libelleFermer="Fermer" echecParDefaut="Retrait de la désignation impossible."
        envoyer={(motif) => apiFetch(url(contrat), { method: 'PATCH', body: JSON.stringify({ remplaceContratId: null, motif }) })}
        onClose={() => setRetrait(false)} onFait={() => { setRetrait(false); onModifie(); }} />}
    </div>
  );
}
