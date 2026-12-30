import type { ContratRecurrent } from './contratsRecurrents';

// Commercial d'un contrat récurrent (lot (i), sous-lot I-4a ; cadrage d'I-4, version 2, #1080, commentaire 8185095911, règle 3) :
// facultatif, jamais sur un contrat de maintenance ; changé par sa propre action, avec un motif, tant que le mois de commission de
// la signature n'est pas arrêté (règle 8 du cadrage du lot, validée par Nelson le 27-12-2026). Le serveur contrôle tout ; l'écran
// affiche ses refus tels quels.
export const LIBELLE_COMMERCIAL_CONTRAT = 'Commercial (commissions)';
export const AIDE_COMMERCIAL_CONTRAT = 'Facultatif. Il se change ensuite depuis la fiche, avec un motif, tant que le mois de commission de la signature n’est pas arrêté.';
// Texte T28 de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), repris mot pour mot : contrat
// qui porte un commercial et dont la signature tombe dans un mois déjà arrêté (contrat créé ou daté après coup).
export const TEXTE_SIGNATURE_MOIS_ARRETE = 'Contrat signé dans un mois déjà arrêté : sa commission sera comptée au premier mois ouvert. Vérifiez qu’elle n’a pas déjà été versée hors d’Iris.';
// Texte T34 de l'avis de l'expert-comptable sur #1136 (R-1136-1), mot pour mot : contrat dont la commission est comptée et figée à
// un arrêté ; T28 ne s'affiche plus.
export const texteCommissionComptee = (mois: string): string =>
  `Commission de ce contrat comptée au mois ${mois.slice(5, 7)}-${mois.slice(0, 4)} et figée à son arrêté : elle ne sera plus comptée.`;
// Date de signature d'un contrat signé dans un mois arrêté : verrouillée par #1132, elle se corrige depuis la réponse de Nelson du
// 30-12-2026, « Correction motivée, sans second compte » (#1080, commentaire 8225451675). Avertissement sous le champ du formulaire
// de modification, qui exige déjà un motif. Texte de la version recommandée par l'avis de l'expert-comptable sur #1140, avec la
// condition de la facture d'échéance (C2 du contrôle de cohérence de #1140).
// La date reste figée dès la première facture d'échéance (réponse de Nelson du 28-11-2026, question 12) : le texte le dit.
export const TEXTE_DATE_SIGNATURE_CORRIGEE = 'Le mois de commission de la signature est arrêté : tant qu’aucune facture d’échéance n’existe, une date erronée se corrige avec le motif de la modification. Une commission déjà comptée reste figée et n’est jamais recomptée ; sinon, la commission est comptée selon la nouvelle date.';
// Le commercial ne se change plus : mois de commission de la signature arrêté (même règle que le refus du serveur).
export const TEXTE_COMMERCIAL_FIGE = 'Le mois de commission de la signature est arrêté : le commercial ne se change plus. Une erreur se corrige par une régularisation motivée.';

export type Commercial = { id: string; name: string };
export const avecCommercial = (contrat: Pick<ContratRecurrent, 'type'>): boolean => contrat.type !== 'MAINTENANCE';
export const commercialLisible = (commercial: Commercial | null | undefined): string => commercial?.name ?? 'Aucun';
