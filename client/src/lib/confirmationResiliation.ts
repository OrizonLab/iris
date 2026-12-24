import { planningDayToIso } from './contractPlanningDate';

// ---------------------------------------------------------------------------
// Confirmation au client d'une résiliation à son initiative, notée (lot K-3b-3 ; code de la consommation, art. L215-1-1) :
// règles d'affichage qui reflètent celles du serveur (confirmationResiliation.ts), seul juge. Iris n'envoie rien : la société
// confirme hors d'Iris (lettre ou courriel) et note l'envoi. Textes : choix d'affichage par défaut, à confirmer.
// ---------------------------------------------------------------------------

export type CanalConfirmationResiliation = 'LETTRE' | 'COURRIEL';
export const LIBELLES_CANAL_CONFIRMATION: Record<CanalConfirmationResiliation, string> = { LETTRE: 'Lettre', COURRIEL: 'Courriel' };
export type CodeConfirmation = 'SANS_OBJET' | 'A_CONFIRMER' | 'A_RENOUVELER' | 'CONFIRMEE';

export type ConfirmationNotee = {
  id: string; dateFinAnnoncee: string; dateEnvoi: string; canal: CanalConfirmationResiliation; reference: string | null; auteurNom: string;
  createdAt: string; portee: string; annulation: { motif: string; le: string; parNom: string } | null;
};
export type EtatConfirmations = {
  aujourdhui: string;
  etat: { code: CodeConfirmation; libelle: string; alerte: string | null; dateFin: string | null };
  confirmations: ConfirmationNotee[];
};
export type ResiliationAConfirmer = {
  contratId: string; libelle: string; client: { id: string; raisonSociale: string }; dateReception: string; dateFin: string;
  statut: CodeConfirmation; libelleStatut: string; message: string;
};

// Section affichée quand une résiliation du client est notée, ou qu'une confirmation a été notée (même annulée).
export const sectionConfirmationVisible = (e: EtatConfirmations) => e.etat.code !== 'SANS_OBJET' || e.confirmations.length > 0;
// Saisie proposée : contrat actif ou terminé, résiliation du client sans confirmation en vigueur (le serveur juge).
export const saisieConfirmationProposee = (e: EtatConfirmations, statutContrat: string) =>
  statutContrat !== 'ANNULE' && (e.etat.code === 'A_CONFIRMER' || e.etat.code === 'A_RENOUVELER');
export const tonEtatConfirmation = (code: CodeConfirmation) =>
  code === 'CONFIRMEE' ? 'text-emerald-700' : code === 'SANS_OBJET' ? 'text-gray-600' : 'text-amber-800';

// Texte de R-1029-1 de l'avis de l'expert-comptable sur la PR #1029, mot pour mot.
export const AIDE_CONFIRMATION = 'Iris n’envoie rien : confirmez au client, hors d’Iris, la réception de sa résiliation, le dernier jour du service et les effets de la résiliation, par lettre ou par courriel, puis notez l’envoi. Seule la dernière confirmation notée fait foi : si la date d’effet est corrigée, une nouvelle confirmation se note, même pour une date déjà annoncée auparavant.';

export type SaisieConfirmation = { dateEnvoi: string; canal: CanalConfirmationResiliation | ''; reference: string };
export const REFERENCE_CONFIRMATION_MIN = 3;
export const REFERENCE_CONFIRMATION_MAX = 100;
// Contrôle de la saisie avant envoi (message, ou null) ; le serveur juge les bornes de la date.
export function erreurSaisieConfirmation(s: SaisieConfirmation): string | null {
  if (!planningDayToIso(s.dateEnvoi.trim())) return 'La date d’envoi de la confirmation doit être valide au format JJ-MM-AAAA.';
  if (!s.canal) return 'Choisissez le canal de la confirmation : lettre ou courriel.';
  const reference = s.reference.trim();
  const longueur = [...reference].length;
  if (reference && (longueur < REFERENCE_CONFIRMATION_MIN || longueur > REFERENCE_CONFIRMATION_MAX || /[\p{Cc}\p{Cf}]/u.test(reference))) {
    return 'La référence de la confirmation compte de 3 à 100 caractères, sans caractère de contrôle (ou laissez-la vide).';
  }
  return null;
}
export function corpsConfirmation(s: SaisieConfirmation) {
  const reference = s.reference.trim();
  return { dateEnvoi: s.dateEnvoi.trim(), canal: s.canal, ...(reference ? { reference } : {}) };
}
