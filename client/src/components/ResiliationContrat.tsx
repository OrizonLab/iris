import { useId, useState } from 'react';
import { apiFetch } from '../api';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { planningDayToIso } from '../lib/contractPlanningDate';
import { jourCivilEntrepriseIso } from '../lib/dateFormatting';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import {
  jourDe, LIBELLES_CANAL_RESILIATION, LIBELLES_INITIATIVE_RESILIATION, LIBELLES_NATURE_RESILIATION, ORDRE_CANAUX_RESILIATION, type CanalResiliation,
  type ContratRecurrent, type Echeancier, type InitiativeResiliation, type NatureResiliation,
} from '../lib/contratsRecurrents';
import {
  AIDE_ANNULATION, AIDE_CORRECTION, AIDE_DATE_ENVOI, AIDE_JUSQU_AU_TERME, aideDelaiRetractation, CANAL_PRECISION_MAX, CANAL_PRECISION_MIN, intituleCanalSaisie, aideNature, avertissementEngagement, caseJusquAuTermeProposee, corpsAnnulation,
  corpsCorrection, corpsResiliation, effetPasse, erreurSaisieCorrection, LIBELLE_BOUTON_CORRECTION, LIBELLE_CASE_JUSQU_AU_TERME,
  erreurSaisieAnnulation, erreurSaisieResiliation, MOYEN_ACCORD_MAX, MOYEN_ACCORD_MIN, naturesProposees, texteEffetCorrigePasse, texteEffetPasse,
  type SaisieAnnulation, type SaisieResiliation,
} from '../lib/resiliationContrat';

// ---------------------------------------------------------------------------
// Formulaires de la résiliation d'un contrat récurrent, depuis sa fiche (lot K-3b-1, après K-3a-2a, #1000) : noter une
// résiliation (POST /api/contrats-recurrents/:id/resiliation) et l'annuler avant sa date d'effet, avec l'accord du client
// (…/resiliation/annulation ; « Avant l'effet, accord noté »). Mêmes droits que le registre ; le serveur juge les dates, la nature
// et le contrat, et l'écran affiche son refus tel quel, saisie gardée. Les règles d'affichage (natures proposées, aides, T7,
// confirmation d'une date d'effet passée) sont dans lib/resiliationContrat.ts. Depuis K-3a-3b : case « jusqu'au terme » (facture
// unique de l'engagement restant, #1016) ; cochée, elle remplace l'avertissement T7 par son aide (B2 du contrôle du cadrage).
// Depuis K-3a-4 : corriger la date d'effet passée, avec un motif (…/resiliation/correction ; réponse de Nelson du 23-12-2026,
// « Oui, correction motivée ») ; même confirmation d'une date passée ; avertissements du serveur affichés tels quels.
// ---------------------------------------------------------------------------
const MESSAGE_MOTIF = `Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`;

async function envoyer(url: string, corps: object, echec: string): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; erreur: string }> {
  try {
    const reponse = await apiFetch(url, { method: 'POST', body: JSON.stringify(corps) });
    const data = await reponse.json().catch(() => ({}));
    if (!reponse.ok) return { ok: false, erreur: (data as { error?: string })?.error || echec };
    return { ok: true, data: data as Record<string, unknown> };
  } catch {
    return { ok: false, erreur: 'Impossible de joindre le serveur.' };
  }
}

export function NoterResiliation({ contrat, echeancier, aujourdhui, onFait, onFermer }: {
  contrat: ContratRecurrent; echeancier: Echeancier | null; aujourdhui?: string; onFait: (avertissements: string[]) => void; onFermer: () => void;
}) {
  const id = useId();
  const fuseau = useCompanyTimezone();
  // Jour de la société rendu par le serveur : celui de la fiche (gardé aussi quand l'échéancier est refusé, 422), sinon celui de l'échéancier.
  const jourSociete = aujourdhui ?? echeancier?.aujourdhui;
  const [saisie, setSaisie] = useState<SaisieResiliation>({ dateDemande: '', initiative: '', nature: '', dateEffet: '', motif: '', jusquAuTerme: false, canal: '', canalPrecision: '', dateEnvoi: '' });
  const [confirmation, setConfirmation] = useState(false);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const natures = naturesProposees(saisie.initiative, contrat.reconductionTacite);
  const effetIso = planningDayToIso(saisie.dateEffet.trim());
  const caseProposee = caseJusquAuTermeProposee(saisie.initiative, saisie.nature, contrat);
  const jusquAuTerme = caseProposee && saisie.jusquAuTerme === true;
  const engagement = jusquAuTerme ? null : avertissementEngagement(saisie.nature, saisie.initiative, effetIso, echeancier?.finEngagement, contrat.regimeConsommateur);
  const aide = aideNature(saisie.nature, contrat);

  // La case se décoche quand l'initiative ou la nature change : elle ne part jamais pour une autre résiliation.
  const choisirInitiative = (initiative: InitiativeResiliation) =>
    setSaisie((s) => ({ ...s, initiative, jusquAuTerme: false, nature: s.nature && naturesProposees(initiative, contrat.reconductionTacite).includes(s.nature) ? s.nature : '' }));

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const incomplet = erreurSaisieResiliation(saisie, natures);
    if (incomplet) { setErreur(incomplet); return; }
    const motif = motifInterventionValide(saisie.motif);
    if (!motif) { setErreur(MESSAGE_MOTIF); return; }
    setErreur('');
    // Date d'effet passée (ou jour de la société inconnu) : rien n'est envoyé sans la confirmation (R1 du contrôle du cadrage).
    if (effetIso && effetPasse(effetIso, jourSociete, jourCivilEntrepriseIso(fuseau)) && !confirmation) { setConfirmation(true); return; }
    setEnvoi(true);
    const resultat = await envoyer(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/resiliation`, corpsResiliation({ ...saisie, jusquAuTerme }, motif), 'Résiliation du contrat récurrent impossible.');
    setEnvoi(false);
    if (!resultat.ok) { setErreur(resultat.erreur); return; }
    const avertissements = Array.isArray(resultat.data.avertissements) ? resultat.data.avertissements.filter((a): a is string => typeof a === 'string') : [];
    onFait(avertissements);
  };

  return (
    <form aria-label="Noter une résiliation" onSubmit={enregistrer} noValidate className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold m-0">Noter une résiliation</h2>
      <fieldset className="m-0 p-0 border-0">
        <legend className="text-sm text-gray-700">Initiative</legend>
        <div className="flex flex-wrap gap-4 mt-1">{(['CLIENT', 'SOCIETE'] as InitiativeResiliation[]).map((code) => (
          <label key={code} className="text-sm flex items-center gap-2">
            <input type="radio" name={`${id}-initiative`} value={code} checked={saisie.initiative === code} onChange={() => choisirInitiative(code)} />
            {LIBELLES_INITIATIVE_RESILIATION[code]}
          </label>))}</div>
      </fieldset>
      <label htmlFor={`${id}-nature`} className="text-sm text-gray-700 block">Nature
        <select id={`${id}-nature`} className="form-input mt-1" value={saisie.nature} disabled={!saisie.initiative}
          onChange={(e) => setSaisie({ ...saisie, nature: e.target.value as NatureResiliation | '', jusquAuTerme: false })}>
          <option value="">Choisir la nature</option>
          {natures.map((n) => <option key={n} value={n}>{LIBELLES_NATURE_RESILIATION[n]}</option>)}
        </select>
      </label>
      {aide && <p className="text-sm text-gray-700 m-0">{aide}</p>}
      {saisie.nature === 'RETRACTATION' && <p className="text-sm text-gray-700 m-0">{aideDelaiRetractation(contrat.dateSignature)}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-demande`} className="text-sm text-gray-700">Date de réception de la résiliation (JJ-MM-AAAA)
          <input id={`${id}-demande`} inputMode="numeric" className="form-input mt-1" value={saisie.dateDemande}
            onChange={(e) => setSaisie({ ...saisie, dateDemande: e.target.value })} />
        </label>
        <label htmlFor={`${id}-effet`} className="text-sm text-gray-700">Date d’effet (dernier jour du service, inclus) (JJ-MM-AAAA)
          <input id={`${id}-effet`} inputMode="numeric" className="form-input mt-1" value={saisie.dateEffet}
            onChange={(e) => { setSaisie({ ...saisie, dateEffet: e.target.value }); setConfirmation(false); }} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-canal`} className="text-sm text-gray-700">{intituleCanalSaisie(saisie.initiative)}
          <select id={`${id}-canal`} className="form-input mt-1" value={saisie.canal ?? ''}
            onChange={(e) => setSaisie({ ...saisie, canal: e.target.value as CanalResiliation | '' })}>
            <option value="">Choisir le canal</option>
            {ORDRE_CANAUX_RESILIATION.map((c) => <option key={c} value={c}>{LIBELLES_CANAL_RESILIATION[c]}</option>)}
          </select>
        </label>
        <label htmlFor={`${id}-envoi`} className="text-sm text-gray-700">Date d’envoi (facultative) (JJ-MM-AAAA)
          <input id={`${id}-envoi`} inputMode="numeric" className="form-input mt-1" value={saisie.dateEnvoi ?? ''}
            onChange={(e) => setSaisie({ ...saisie, dateEnvoi: e.target.value })} />
        </label>
      </div>
      {saisie.canal === 'AUTRE' && <label htmlFor={`${id}-precision`} className="text-sm text-gray-700 block">Précision du canal (obligatoire)
        <input id={`${id}-precision`} className="form-input mt-1" value={saisie.canalPrecision ?? ''} onChange={(e) => setSaisie({ ...saisie, canalPrecision: e.target.value })}
          placeholder={`De ${CANAL_PRECISION_MIN} à ${CANAL_PRECISION_MAX} caractères`} />
      </label>}
      <p className="text-sm text-gray-700 m-0">{AIDE_DATE_ENVOI}</p>
      {caseProposee && <div className="space-y-1">
        <label className="text-sm flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={saisie.jusquAuTerme === true} onChange={(e) => setSaisie({ ...saisie, jusquAuTerme: e.target.checked })} />
          <span>{LIBELLE_CASE_JUSQU_AU_TERME}</span>
        </label>
        {jusquAuTerme && <p className="text-sm text-amber-800 m-0">{AIDE_JUSQU_AU_TERME}</p>}
      </div>}
      {engagement && <p className="text-sm text-amber-800 m-0">{engagement}</p>}
      <label htmlFor={`${id}-motif`} className="text-sm text-gray-700 block">Motif (obligatoire)
        <input id={`${id}-motif`} className="form-input mt-1" value={saisie.motif} onChange={(e) => setSaisie({ ...saisie, motif: e.target.value })}
          placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
      </label>
      {confirmation && effetIso && <p role="alert" className="text-sm text-amber-900 font-medium m-0">{texteEffetPasse(effetIso, Boolean(jourSociete), jusquAuTerme)}</p>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">
          {envoi ? 'Enregistrement…' : confirmation ? 'Confirmer la date passée' : 'Noter la résiliation'}
        </button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
    </form>
  );
}

export function AnnulerResiliation({ contrat, onFait, onFermer }: { contrat: ContratRecurrent; onFait: () => void; onFermer: () => void }) {
  const id = useId();
  const [saisie, setSaisie] = useState<SaisieAnnulation>({ motif: '', dateAccordClient: '', moyenAccordClient: '' });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const motif = motifInterventionValide(saisie.motif);
    if (!motif) { setErreur(MESSAGE_MOTIF); return; }
    const incomplet = erreurSaisieAnnulation(saisie);
    if (incomplet) { setErreur(incomplet); return; }
    setErreur('');
    setEnvoi(true);
    const resultat = await envoyer(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/resiliation/annulation`, corpsAnnulation(saisie, motif), 'Annulation de la résiliation impossible.');
    setEnvoi(false);
    if (!resultat.ok) { setErreur(resultat.erreur); return; }
    onFait();
  };

  return (
    <form aria-label="Annuler la résiliation" onSubmit={enregistrer} noValidate className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold m-0">Annuler la résiliation</h2>
      <p className="text-sm text-gray-700 m-0">{AIDE_ANNULATION}</p>
      <label htmlFor={`${id}-motif`} className="text-sm text-gray-700 block">Motif (obligatoire)
        <input id={`${id}-motif`} className="form-input mt-1" value={saisie.motif} onChange={(e) => setSaisie({ ...saisie, motif: e.target.value })}
          placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-accord`} className="text-sm text-gray-700">Date de l’accord du client (JJ-MM-AAAA)
          <input id={`${id}-accord`} inputMode="numeric" className="form-input mt-1" value={saisie.dateAccordClient}
            onChange={(e) => setSaisie({ ...saisie, dateAccordClient: e.target.value })} />
        </label>
        <label htmlFor={`${id}-moyen`} className="text-sm text-gray-700">Moyen de l’accord du client
          <input id={`${id}-moyen`} className="form-input mt-1" value={saisie.moyenAccordClient}
            onChange={(e) => setSaisie({ ...saisie, moyenAccordClient: e.target.value })} placeholder={`courriel du client (de ${MOYEN_ACCORD_MIN} à ${MOYEN_ACCORD_MAX} caractères)`} />
        </label>
      </div>
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : 'Confirmer l’annulation'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
    </form>
  );
}

export function CorrigerDateEffet({ contrat, aujourdhui, onFait, onFermer }: {
  contrat: ContratRecurrent; aujourdhui?: string; onFait: (avertissements: string[]) => void; onFermer: () => void;
}) {
  const id = useId();
  const fuseau = useCompanyTimezone();
  const [saisie, setSaisie] = useState({ dateEffet: jourDe(contrat.resiliationEffetLe), motif: '' });
  const [confirmation, setConfirmation] = useState(false);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const effetIso = planningDayToIso(saisie.dateEffet.trim());

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const incomplet = erreurSaisieCorrection(saisie.dateEffet, contrat.resiliationEffetLe);
    if (incomplet) { setErreur(incomplet); return; }
    const motif = motifInterventionValide(saisie.motif);
    if (!motif) { setErreur(MESSAGE_MOTIF); return; }
    setErreur('');
    // Date corrigée passée (ou jour de la société inconnu) : rien n'est envoyé sans la confirmation (même règle qu'à la saisie).
    if (effetIso && effetPasse(effetIso, aujourdhui, jourCivilEntrepriseIso(fuseau)) && !confirmation) { setConfirmation(true); return; }
    setEnvoi(true);
    const resultat = await envoyer(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/resiliation/correction`, corpsCorrection(saisie.dateEffet, motif), 'Correction de la date d’effet impossible.');
    setEnvoi(false);
    if (!resultat.ok) { setErreur(resultat.erreur); return; }
    const avertissements = Array.isArray(resultat.data.avertissements) ? resultat.data.avertissements.filter((a): a is string => typeof a === 'string') : [];
    onFait(avertissements);
  };

  return (
    <form aria-label={LIBELLE_BOUTON_CORRECTION} onSubmit={enregistrer} noValidate className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold m-0">{LIBELLE_BOUTON_CORRECTION}</h2>
      <p className="text-sm text-gray-700 m-0">{AIDE_CORRECTION}</p>
      <p className="text-sm text-gray-700 m-0">
        Résiliation reçue le {jourDe(contrat.resiliationDemandeLe)} ; initiative : {(LIBELLES_INITIATIVE_RESILIATION[contrat.resiliationInitiative as InitiativeResiliation] ?? '—').toLocaleLowerCase('fr-FR')} ;
        {' '}nature : {LIBELLES_NATURE_RESILIATION[contrat.resiliationNature as NatureResiliation] ?? '—'} ; dernier jour du service noté : {jourDe(contrat.resiliationEffetLe)}.
      </p>
      <label htmlFor={`${id}-effet`} className="text-sm text-gray-700 block">Date d’effet corrigée, dernier jour du service inclus (JJ-MM-AAAA)
        <input id={`${id}-effet`} inputMode="numeric" className="form-input mt-1" value={saisie.dateEffet}
          onChange={(e) => { setSaisie({ ...saisie, dateEffet: e.target.value }); setConfirmation(false); }} />
      </label>
      <label htmlFor={`${id}-motif`} className="text-sm text-gray-700 block">Motif de la correction (obligatoire)
        <input id={`${id}-motif`} className="form-input mt-1" value={saisie.motif} onChange={(e) => setSaisie({ ...saisie, motif: e.target.value })}
          placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
      </label>
      {confirmation && effetIso && <p role="alert" className="text-sm text-amber-900 font-medium m-0">{texteEffetCorrigePasse(effetIso, Boolean(aujourdhui), contrat.resiliationJusquAuTerme === true)}</p>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">
          {envoi ? 'Enregistrement…' : confirmation ? 'Confirmer la date passée' : 'Corriger la date d’effet'}
        </button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
    </form>
  );
}

// Avertissements rendus par le serveur après une résiliation notée (ou une date d'effet corrigée, K-3a-4), affichés sur la fiche
// jusqu'à leur fermeture.
export function AvertissementsResiliation({ avertissements, onFermer, titre = 'Résiliation notée. Points à vérifier :' }: { avertissements: string[]; onFermer: () => void; titre?: string }) {
  if (avertissements.length === 0) return null;
  return (
    <section aria-label="Avertissements de la résiliation" className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-2 min-w-0">
      <p className="font-semibold text-amber-900 m-0">{titre}</p>
      <ul className="list-disc pl-5 m-0 space-y-1">{avertissements.map((a) => <li key={a} className="text-sm text-amber-900 break-words">{a}</li>)}</ul>
      <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer les avertissements</button>
    </section>
  );
}
