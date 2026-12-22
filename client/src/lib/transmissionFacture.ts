import { formatCompanyDateTime, jourFrancais } from './dateFormatting';

// ---------------------------------------------------------------------------
// Transmission d'une facture ou d'un avoir émis faite hors d'Iris, notée avec sa date et son canal (lot K-2d ; réponse de
// Nelson du 22-12-2026 à Q-981-5, « Oui, date et canal » ; huit choix du commentaire 7953976007 de #980). Routes
// GET et POST /api/factures/:id/transmissions, POST /api/factures/:id/transmissions/:transmissionId/annulation
// (server/src/domaines/factures/transmissions.ts) ; le serveur contrôle tout et l'écran affiche ses refus tels quels.
// ---------------------------------------------------------------------------
export const CANAUX_TRANSMISSION = ['PLATEFORME_AGREEE', 'CHORUS_PRO', 'COURRIER', 'REMISE_EN_MAIN_PROPRE', 'COURRIEL_HORS_IRIS'] as const;
export type CanalTransmission = typeof CANAUX_TRANSMISSION[number];

// Libellés des canaux (liste fermée, choix 1), dans une phrase : « Transmise le JJ-MM-AAAA par courrier ».
export const LIBELLES_CANAL_TRANSMISSION: Record<CanalTransmission, string> = {
  PLATEFORME_AGREEE: 'plateforme agréée',
  CHORUS_PRO: 'Chorus Pro',
  COURRIER: 'courrier',
  REMISE_EN_MAIN_PROPRE: 'remise en main propre',
  COURRIEL_HORS_IRIS: 'courriel envoyé hors d’Iris',
};
// Libellés de la liste de choix, avec une majuscule.
export const OPTIONS_CANAL_TRANSMISSION: { valeur: CanalTransmission; libelle: string }[] = CANAUX_TRANSMISSION.map((valeur) => {
  const libelle = LIBELLES_CANAL_TRANSMISSION[valeur];
  return { valeur, libelle: libelle.charAt(0).toUpperCase() + libelle.slice(1) };
});

export type TransmissionNotee = {
  id: string; canal: CanalTransmission; dateTransmission: string; apresEmission: boolean; avertissement: string | null;
  raisonAvertissement: string | null;
  auteurNom: string; createdAt: string;
  annulation: { motif: string; le: string; parNom: string } | null;
};

// Code de la réponse 409 qui demande de confirmer un avertissement (choix 6), et son texte exact à renvoyer.
export const CODE_AVERTISSEMENT_A_CONFIRMER = 'AVERTISSEMENT_A_CONFIRMER';

export const MOTIF_ANNULATION_MIN = 3;
export const MOTIF_ANNULATION_MAX = 500;

// Pastille d'une transmission notée après le jour d'émission de la pièce (section 7, point 6, de l'avis de l'expert-comptable
// sur #986).
export const PASTILLE_APRES_EMISSION = 'Transmise après le jour de son émission';

// Rappel du panneau : ce que la saisie dit, et ce qu'elle ne fait pas (Iris ne transmet rien par ces canaux).
export const NOTE_SAISIE_TRANSMISSION = 'Notez ici une transmission faite hors d’Iris, avec sa date et son canal : Iris ne transmet rien par ces canaux. Une transmission notée par erreur s’annule avec un motif ; elle reste visible, barrée.';

// Rappel quand la pièce a déjà une transmission non annulée (N-989-7 de l'avis de l'expert-comptable sur #989 ; BOI-TVA-DECLA-
// 30-20-30-20 § 120 ; guide pratique de la DGFiP, réponse 15).
export const RAPPEL_DOUBLE_TRANSMISSION = 'Cette pièce a déjà une transmission notée : une seconde transmission est un double, à présenter au client comme « duplicata », « copie » ou « copie de continuité », et non comme une nouvelle facture.';

const DATE_HEURE = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } as const;

// « Transmise le JJ-MM-AAAA par courrier ; notée le JJ-MM-AAAA HH:MM par Nom ».
export function libelleTransmission(transmission: Pick<TransmissionNotee, 'canal' | 'dateTransmission' | 'auteurNom' | 'createdAt'>, fuseau: string): string {
  const canal = LIBELLES_CANAL_TRANSMISSION[transmission.canal] ?? transmission.canal;
  return `Transmise le ${jourFrancais(transmission.dateTransmission)} par ${canal} ; notée le ${formatCompanyDateTime(transmission.createdAt, fuseau, DATE_HEURE)} par ${transmission.auteurNom}`;
}

// « Annulée le JJ-MM-AAAA HH:MM par Nom : motif ».
export function libelleAnnulationTransmission(annulation: NonNullable<TransmissionNotee['annulation']>, fuseau: string): string {
  return `Annulée le ${formatCompanyDateTime(annulation.le, fuseau, DATE_HEURE)} par ${annulation.parNom} : ${annulation.motif}`;
}

// Motif d'annulation saisi : sans espace autour, 3 à 500 caractères, sans caractère de contrôle (même règle que le serveur).
export function motifAnnulationValide(motif: string): string | null {
  const texte = motif.trim();
  const longueur = [...texte].length;
  return longueur >= MOTIF_ANNULATION_MIN && longueur <= MOTIF_ANNULATION_MAX && !/[\p{Cc}\p{Cf}]/u.test(texte) ? texte : null;
}

// Raison de la transmission malgré l'avertissement (K-2e ; réponse de Nelson du 22-12-2026 à 18:25:20 UTC à Q-989-1, « Oui,
// une raison obligatoire ») : exigée avec la confirmation ; bornes de l'option (c) de l'avis de l'expert-comptable sur #989
// (lecture retenue, à confirmer), mêmes bornes et même règle que le motif d'une annulation (3 à 500 caractères, sans caractère
// de contrôle), contrôlées aussi par le serveur.
export const RAISON_AVERTISSEMENT_MIN = 3;
export const RAISON_AVERTISSEMENT_MAX = 500;
export const LIBELLE_CHAMP_RAISON_AVERTISSEMENT = 'Raison de la transmission malgré l’avertissement (obligatoire)';
// Aide sous le champ (N-993-2 de l'avis de l'expert-comptable sur #993, d'après le guide pratique de la DGFiP, réponse 14).
export const AIDE_RAISON_AVERTISSEMENT = 'Précisez la difficulté rencontrée et, s’il y a lieu, les échanges avec le client et la régularisation prévue.';
export const REFUS_RAISON_AVERTISSEMENT_ECRAN = `La raison doit compter de ${RAISON_AVERTISSEMENT_MIN} à ${RAISON_AVERTISSEMENT_MAX} caractères, sans caractère de contrôle.`;
export function raisonAvertissementValide(raison: string): string | null {
  const texte = raison.trim();
  const longueur = [...texte].length;
  return longueur >= RAISON_AVERTISSEMENT_MIN && longueur <= RAISON_AVERTISSEMENT_MAX && !/[\p{Cc}\p{Cf}]/u.test(texte) ? texte : null;
}

// « Raison de la transmission malgré l'avertissement : … », sous l'avertissement confirmé d'une transmission notée.
export function libelleRaisonAvertissement(raison: string): string {
  return `Raison de la transmission malgré l’avertissement : ${raison}`;
}
