import { useState } from 'react';
import { apiFetch } from '../api';
import { valeurSaisie } from '../lib/mainOeuvre';
import { MOTIF_TAUX_REMISE, TITRE_TAUX_REMISE } from '../lib/saisiesDecimales';
import { LIBELLE_REMISE } from '../lib/contratsRecurrents';
import ReglageMentionRegularisation from './ReglageMentionRegularisation';
import ReglageAugmentationAbonnements from './ReglageAugmentationAbonnements';

// ---------------------------------------------------------------------------
// Réglages « Contrats récurrents » de l'administration (correctif des montants du 05-12-2026) : les trois taux de remise
// pour paiement d'avance d'un abonnement à échoir, selon sa périodicité de facturation (« Les trois taux de remise sont des
// réglages de la société, vides par défaut (pas de valeur inventée). Ils préremplissent le contrat à sa création. »).
// Pourcentages d'au moins 0 et de moins de 100, deux décimales au plus ; vide, aucune remise n'est proposée. Leur propre
// formulaire, qui n'envoie que ces trois réglages (PUT /api/parametres, comme les autres réglages) ; le serveur les
// contrôle et journalise chaque changement. Sans effet sur les contrats déjà créés, qui gardent leur taux. Les bornes de
// la durée d'engagement, réglées par l'API seule, n'y sont pas ajoutées (hors périmètre du correctif).
// Depuis K-1b-3 : le texte de la mention de régularisation de fin d'année, dans la même section et son propre formulaire
// (ReglageMentionRegularisation ; choix 11 de la passation, C13) ; Admin.tsx ne change pas.
// Depuis K-4a : le taux d'augmentation annuelle des abonnements, dans la même section et son propre formulaire
// (ReglageAugmentationAbonnements) ; Admin.tsx ne change pas.
// ---------------------------------------------------------------------------
export type RemisesContratsRecurrents = { tauxRemiseTrimestrielle: number | null; tauxRemiseSemestrielle: number | null; tauxRemiseAnnuelle: number | null };
export type ReglagesContratsRecurrents = RemisesContratsRecurrents & { mentionRegularisation?: string | null; tauxAugmentationAbonnements?: number };

const CHAMPS = [
  ['tauxRemiseTrimestrielle', 'trimestrielle'],
  ['tauxRemiseSemestrielle', 'semestrielle'],
  ['tauxRemiseAnnuelle', 'annuelle'],
] as const;

export function ReglageContratsRecurrents({ remises, onEnregistre }: {
  remises: ReglagesContratsRecurrents; onEnregistre: (reglages: Partial<ReglagesContratsRecurrents>) => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');

  const enregistrer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formulaire = new FormData(event.currentTarget);
    // Saisies envoyées telles que tapées (« 2,5 ») ; vide : aucune remise. Le serveur lit la virgule et refuse le reste.
    const corps = Object.fromEntries(CHAMPS.map(([champ]) => [champ, String(formulaire.get(champ) ?? '').trim()]));
    setEnCours(true); setErreur(''); setSucces('');
    try {
      const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify(corps) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setErreur(data.error || 'Enregistrement des remises pour paiement d’avance impossible.');
      onEnregistre({
        tauxRemiseTrimestrielle: data.tauxRemiseTrimestrielle ?? null,
        tauxRemiseSemestrielle: data.tauxRemiseSemestrielle ?? null,
        tauxRemiseAnnuelle: data.tauxRemiseAnnuelle ?? null,
      });
      setSucces('Remises pour paiement d’avance enregistrées. Elles préremplissent les prochains abonnements créés.');
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };

  return <section aria-labelledby="titre-contrats-recurrents" className="card mb-4">
    <h2 id="titre-contrats-recurrents" className="mb-2 text-primary-dark">Contrats récurrents</h2>
    <p className="text-sm text-muted mb-4">
      Remise proposée à la création d’un abonnement à échoir (paiement d’avance), selon sa périodicité de facturation. Aucune
      remise en mensuel, ni à terme échu, ni sur un contrat de maintenance. Vide : aucune remise n’est proposée. Chaque contrat
      garde la remise choisie à sa création, modifiable avec ses options.
    </p>
    {erreur && <p role="alert" className="text-red-600 mb-2">{erreur}</p>}
    {succes && <p role="status" className="text-emerald-700 mb-2">{succes}</p>}
    <form key={CHAMPS.map(([champ]) => remises[champ] ?? '').join('-')} onSubmit={enregistrer} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
      {CHAMPS.map(([champ, periodicite]) => (
        <label key={champ} className="text-sm font-semibold text-gray-700">{LIBELLE_REMISE} : {periodicite} (%)
          <input name={champ} type="text" inputMode="decimal" pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_REMISE}
            defaultValue={valeurSaisie(remises[champ])} className="form-input mt-1 w-40" placeholder="Vide : aucune" />
        </label>
      ))}
      <button type="submit" className="btn btn-primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer les remises'}</button>
    </form>
    <ReglageMentionRegularisation valeur={remises.mentionRegularisation ?? ''} onEnregistre={(mentionRegularisation) => onEnregistre({ mentionRegularisation })} />
    <ReglageAugmentationAbonnements valeur={remises.tauxAugmentationAbonnements} onEnregistre={(tauxAugmentationAbonnements) => onEnregistre({ tauxAugmentationAbonnements })} />
  </section>;
}
