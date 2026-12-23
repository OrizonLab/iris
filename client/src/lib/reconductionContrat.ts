import { planningDayToIso } from './contractPlanningDate';

// ---------------------------------------------------------------------------
// Information avant reconduction d'un contrat récurrent (lot K-3b-2 ; code de la consommation, art. L215-1 ; réponse de Nelson
// du 22-12-2026, « Oui, liste et envoi noté »). Le serveur calcule les dates et les statuts (reconduction.ts) ; ce module ne
// porte que les types, les libellés, l'aide T-A3 de l'avis de l'expert-comptable du 23-12-2026 et les contrôles de saisie.
// Libellés des canaux : ceux de l'avis (A3), choix d'affichage par défaut, à confirmer.
// ---------------------------------------------------------------------------

export type CanalInformationReconduction = 'LETTRE_NOMINATIVE' | 'COURRIEL_DEDIE';
export const LIBELLES_CANAL_INFORMATION: Record<CanalInformationReconduction, string> = {
  LETTRE_NOMINATIVE: 'Lettre nominative dédiée', COURRIEL_DEDIE: 'Courrier électronique dédié',
};
export const AIDE_CANAL_INFORMATION = 'Lettre nominative ou courrier électronique consacrés à cette information, avec la date limite dans un encadré apparent (code de la consommation, art. L215-1) : une mention sur une facture ou dans un message commercial ne suffit pas. Gardez une copie de l’envoi et sa preuve (accusé de réception, signature, trace de l’envoi).';

export type CodeStatutReconduction = 'A_INFORMER' | 'INFORME' | 'TARDIVE' | 'NON_INFORME';
export type ReconductionSuivie = {
  dateReconduction: string; dateLimite: string; fenetreDebut: string; fenetreFin: string;
  code: CodeStatutReconduction; libelle: string; fenetreOuverte: boolean; alerte: string | null;
};
export type EnvoiInformation = {
  id: string; dateReconduction: string; dateLimite: string; fenetreDebut: string; fenetreFin: string; dateEnvoi: string;
  canal: CanalInformationReconduction; reference: string | null; avertissement: string | null; auteurNom: string; createdAt: string;
  annulation: { motif: string; le: string; parNom: string } | null;
};
export type CalendrierReconduction = {
  aujourdhui: string; concerne: boolean; alerteOptions: string | null; reconductions: ReconductionSuivie[]; envois: EnvoiInformation[];
};
export type LigneReconductionAInformer = Omit<ReconductionSuivie, 'libelle'> & { contratId: string; libelle: string; statut: string; client: { id: string; raisonSociale: string } };
export type AlerteReconduction = {
  contratId: string; libelle: string; client: { id: string; raisonSociale: string }; dateReconduction: string | null; message: string; statut?: string;
};

// Section affichée sur la fiche : contrat concerné, ou options incomplètes à signaler (R-K3b2-4).
export const sectionReconductionVisible = (c: Pick<CalendrierReconduction, 'concerne' | 'alerteOptions'> | null) =>
  Boolean(c && (c.concerne || c.alerteOptions));

// Couleur d'un statut : alerte en rouge, information faite en vert, à informer en ambre.
export const tonStatutReconduction = (code: CodeStatutReconduction) =>
  code === 'INFORME' ? 'text-emerald-700' : code === 'A_INFORMER' ? 'text-amber-800' : 'text-red-700';

export type SaisieEnvoi = { dateReconduction: string; dateEnvoi: string; canal: CanalInformationReconduction | ''; reference: string };
export const REFERENCE_MIN = 3;
export const REFERENCE_MAX = 100;
// Contrôle de la saisie avant envoi (message, ou null) ; le serveur juge les dates et la fenêtre.
export function erreurSaisieEnvoi(s: SaisieEnvoi): string | null {
  if (!s.dateReconduction) return 'Choisissez la reconduction visée par l’envoi.';
  if (!planningDayToIso(s.dateEnvoi.trim())) return 'La date de l’envoi doit être valide au format JJ-MM-AAAA.';
  if (!s.canal) return 'Choisissez le canal de l’envoi : lettre nominative dédiée ou courrier électronique dédié.';
  const reference = s.reference.trim();
  const longueur = [...reference].length;
  if (reference && (longueur < REFERENCE_MIN || longueur > REFERENCE_MAX || /[\p{Cc}\p{Cf}]/u.test(reference))) {
    return 'La référence de l’envoi compte de 3 à 100 caractères, sans caractère de contrôle (ou laissez-la vide).';
  }
  return null;
}
// Corps envoyé : date de l'envoi telle que saisie (le serveur lit JJ-MM-AAAA), référence omise si vide, avertissement confirmé
// par son texte exact (409 AVERTISSEMENT_A_CONFIRMER, comme une transmission de facture).
export function corpsEnvoi(s: SaisieEnvoi, avertissementConfirme?: string) {
  const reference = s.reference.trim();
  return {
    dateReconduction: s.dateReconduction, dateEnvoi: s.dateEnvoi.trim(), canal: s.canal,
    ...(reference ? { reference } : {}), ...(avertissementConfirme ? { avertissementConfirme } : {}),
  };
}
