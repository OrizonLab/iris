import { useId, useState } from 'react';
import { apiFetch } from '../api';
import { valeurSaisie } from '../lib/mainOeuvre';
import { MOTIF_TAUX_REMISE } from '../lib/saisiesDecimales';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import {
  augmentationLisible, LIBELLE_AUGMENTATION, RAPPEL_CLAUSE_AUGMENTATION, TITRE_TAUX_AUGMENTATION, type ContratRecurrent,
} from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Modification de l'augmentation annuelle d'un abonnement actif, depuis sa fiche (lot (k), K-4a ; réponse de Nelson du
// 21-12-2026, « Copié sur chaque contrat » : modifiable avec un motif). PATCH /api/contrats-recurrents/:id/taux-augmentation
// (mêmes droits que le registre) ; le serveur contrôle le taux et le motif, refuse un taux inchangé et journalise le
// changement ; l'écran affiche son refus tel quel. Le rappel de la clause du contrat signé est affiché avant l'envoi, sans le
// bloquer (avis de l'expert-comptable du 21-12-2026, R-K4-5). Le nouveau taux vaut pour les augmentations posées à partir du
// changement, jamais avant (K-4b, choix 1).
// ---------------------------------------------------------------------------
export function AugmentationContrat({ contrat, onFait, onFermer }: {
  contrat: ContratRecurrent; onFait: () => void; onFermer: () => void;
}) {
  const id = useId();
  const [taux, setTaux] = useState(valeurSaisie(contrat.tauxAugmentation ?? null));
  const [motif, setMotif] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const motifValide = motifInterventionValide(motif);
    if (!motifValide) {
      setErreur(`Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`);
      return;
    }
    setErreur('');
    setEnvoi(true);
    try {
      const reponse = await apiFetch(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/taux-augmentation`, {
        method: 'PATCH', body: JSON.stringify({ tauxAugmentation: taux.trim(), motif: motifValide }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || 'Modification de l’augmentation annuelle impossible.'); return; }
      onFait();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form aria-label={`Modifier l’${LIBELLE_AUGMENTATION.toLowerCase()}`} onSubmit={enregistrer} noValidate
      className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold m-0">Modifier l’{LIBELLE_AUGMENTATION.toLowerCase()}</h2>
      <p className="text-sm text-gray-700 m-0">Taux en place : {augmentationLisible(contrat.tauxAugmentation)}. 0 : aucune augmentation.</p>
      <p className="text-sm text-amber-800 m-0">{RAPPEL_CLAUSE_AUGMENTATION}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-taux`} className="text-sm text-gray-700">Nouveau taux (%)
          <input id={`${id}-taux`} inputMode="decimal" pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_AUGMENTATION} className="form-input mt-1"
            value={taux} onChange={(e) => setTaux(e.target.value)} />
        </label>
        <label htmlFor={`${id}-motif`} className="text-sm text-gray-700">Motif (obligatoire)
          <input id={`${id}-motif`} className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)}
            placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
        </label>
      </div>
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : 'Enregistrer le taux'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
    </form>
  );
}
