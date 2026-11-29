import { useState } from 'react';
import { apiFetch } from '../api';
import { SelecteurClient } from './SelecteurClient';
import { SaisieLigneContrat } from './SaisieLigneContrat';
import { MOTIF_ENTIER_POSITIF, TITRE_ENTIER_POSITIF } from '../lib/saisiesDecimales';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import {
  corpsCreation, corpsModification, LIBELLES_PERIODICITE, LIBELLES_TERME, LIBELLES_TYPE, ligneVide, optionsDe, optionsVides,
  type ContratRecurrent, type LigneSaisie, type OptionsSaisies, type TypeContratRecurrent,
} from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Création d'un contrat récurrent, ou modification de ses options (lot (k), écran K-1a-3). À la création, aucun
// champ n'est prérempli (lecture retenue de « pas de valeurs par defaut ») : listes sur « Choisir… », dates et nombres vides ; les
// lignes de prix sont facultatives. En modification, les valeurs en place s'affichent ; le client, le type et la
// date de début sont figés et ne se saisissent pas ; seuls les champs changés sont envoyés, avec un motif et la
// version lue (un autre poste a pu modifier le contrat entre-temps). La reconduction tacite ne se propose qu'avec
// un engagement. Les bornes de l'engagement sont des paramètres de la société : l'écran ne les écrit pas, le
// serveur les rappelle dans son refus.
// ---------------------------------------------------------------------------
export function FormulaireContratRecurrent({ contrat, onFait, onAnnuler }: {
  contrat?: ContratRecurrent; onFait: (contrat: ContratRecurrent) => void; onAnnuler: () => void;
}) {
  const modification = !!contrat;
  // Valeurs et version lues à l'ouverture de l'éditeur, figées : une relecture de la fiche pendant l'édition (ajout ou
  // clôture d'une ligne, rattachement) ne change ni la base des champs changés ni la version envoyée. Une modification
  // faite entre-temps par un autre poste est alors refusée par le serveur (409), au lieu d'être écrasée en silence.
  const [initiales] = useState<OptionsSaisies>(() => (contrat ? optionsDe(contrat) : optionsVides()));
  const [versionLue] = useState(contrat?.updatedAt);
  const [options, setOptions] = useState<OptionsSaisies>(initiales);
  const [clientId, setClientId] = useState('');
  const [type, setType] = useState<TypeContratRecurrent | ''>('');
  const [dateDebut, setDateDebut] = useState('');
  const [lignes, setLignes] = useState<LigneSaisie[]>([]);
  const [motif, setMotif] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const option = <K extends keyof OptionsSaisies>(cle: K, valeur: OptionsSaisies[K]) => setOptions((o) => ({ ...o, [cle]: valeur }));

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErreur('');
    let chemin = '/contrats-recurrents';
    let methode = 'POST';
    let corps: Record<string, unknown>;
    if (contrat) {
      corps = corpsModification(initiales, options);
      if (Object.keys(corps).length === 0) { setErreur('Aucune modification à enregistrer.'); return; }
      const motifValide = motifInterventionValide(motif);
      if (!motifValide) { setErreur(`Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`); return; }
      corps = { ...corps, motif: motifValide, expectedUpdatedAt: versionLue };
      chemin = `/contrats-recurrents/${encodeURIComponent(contrat.id)}`;
      methode = 'PATCH';
    } else {
      corps = corpsCreation({ clientId, type, dateDebut }, options, lignes);
    }
    setEnvoi(true);
    try {
      const reponse = await apiFetch(chemin, { method: methode, body: JSON.stringify(corps) });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || 'Enregistrement du contrat récurrent impossible.'); return; }
      onFait(data as ContratRecurrent);
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form onSubmit={enregistrer} className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold">{modification ? 'Modifier le contrat récurrent' : 'Nouveau contrat récurrent'}</h2>
      {!modification && <>
        <SelecteurClient id="client-contrat-recurrent" name="clientId" label="Client du contrat" required valeur={clientId} onChange={(c) => setClientId(c?.id ?? '')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700">Type
            <select required className="form-input mt-1" value={type} onChange={(e) => setType(e.target.value as TypeContratRecurrent | '')}>
              <option value="">Choisir…</option>
              {Object.entries(LIBELLES_TYPE).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
            </select>
          </label>
          <label className="text-sm text-gray-700">Date de début (JJ-MM-AAAA)
            <input required inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
          </label>
        </div>
      </>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-gray-700 sm:col-span-2">Libellé
          <input required minLength={3} maxLength={200} className="form-input mt-1" value={options.libelle} onChange={(e) => option('libelle', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Date de signature (facultative, JJ-MM-AAAA)
          <input inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={options.dateSignature} onChange={(e) => option('dateSignature', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Périodicité de facturation
          <select required className="form-input mt-1" value={options.periodiciteFacturationMois} onChange={(e) => option('periodiciteFacturationMois', e.target.value)}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_PERIODICITE).map(([mois, libelle]) => <option key={mois} value={mois}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">Terme
          <select required className="form-input mt-1" value={options.terme} onChange={(e) => option('terme', e.target.value as OptionsSaisies['terme'])}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_TERME).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">Engagement
          <select required className="form-input mt-1" value={options.engagement} onChange={(e) => option('engagement', e.target.value as OptionsSaisies['engagement'])}>
            <option value="">Choisir…</option>
            <option value="SANS">Sans engagement</option>
            <option value="AVEC">Avec engagement</option>
          </select>
        </label>
        {options.engagement === 'AVEC' && <>
          <label className="text-sm text-gray-700">Durée d’engagement (mois)
            <input required inputMode="numeric" pattern={MOTIF_ENTIER_POSITIF} title={TITRE_ENTIER_POSITIF} className="form-input mt-1" value={options.dureeEngagementMois} onChange={(e) => option('dureeEngagementMois', e.target.value)} />
          </label>
          <label className="text-sm text-gray-700">Reconduction tacite
            <select required className="form-input mt-1" value={options.reconductionTacite} onChange={(e) => option('reconductionTacite', e.target.value as OptionsSaisies['reconductionTacite'])}>
              <option value="">Choisir…</option>
              <option value="OUI">Oui</option>
              <option value="NON">Non</option>
            </select>
          </label>
        </>}
      </div>
      {!modification && <div className="space-y-2">
        <h3 className="font-medium text-gray-800 m-0">Lignes de prix (facultatives)</h3>
        {lignes.map((ligne, i) => (
          <SaisieLigneContrat key={i} ligne={ligne} onChange={(l) => setLignes((ls) => ls.map((x, j) => (j === i ? l : x)))} onRetirer={() => setLignes((ls) => ls.filter((_, j) => j !== i))} />
        ))}
        <button type="button" className="btn btn-secondary" onClick={() => setLignes((ls) => [...ls, ligneVide()])}>Ajouter une ligne de prix</button>
      </div>}
      {modification && <label className="text-sm text-gray-700 block">Motif (obligatoire)
        <input className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
      </label>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : modification ? 'Enregistrer les modifications' : 'Créer le contrat'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onAnnuler}>Fermer</button>
      </div>
    </form>
  );
}
