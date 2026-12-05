import { Prisma } from '@prisma/client';
import { affaireAnnulee } from '../planning/metier';

// --- Intervention d'une affaire annulée ---
// Réponse de Nelson du 05-12-2026 : « Intervention d'une affaire annulée : refusée au planning, mais on peut encore la
// passer « planifiée », « en cours » puis « terminée » par la liste. Je bloquerais aussi ces changements et mettrai
// annulé sur le planning et la possibilité de supprimer uniquement. » ; précisions du même jour : « Oui, annulation
// permise », compte rendu, signature, heures et achats « Refusés aussi », et « Supprimer » « Retire l'événement »
// (l'intervention elle-même reste dans la liste).
//
// Une intervention d'une affaire annulée est une intervention dont l'affaire (chantierId) est au statut ANNULE : issue
// du devis et rattachée au chantier, suite, ou ajoutée ensuite au chantier. Elle ne se planifie, ne se démarre ni ne
// se termine plus ; elle ne reçoit plus ni compte rendu, ni signature, ni coût, ni marque « à suivre », ni envoi, et ne
// se remet pas « à planifier » (lectures retenues, à corriger par Nelson si besoin). Restent son annulation, sauf
// terminée, et la suppression de sa projection au planning, sauf terminée (planning/routes.ts).
//
// L'affaire se relit en base sous verrou partagé (affaireAnnulee de planning/metier.ts, la lecture commune), après le
// verrou de l'intervention et, s'il est pris, celui du contrat, puis le contrôle du périmètre (ordre de
// devis/annulation.ts) : une annulation concurrente du devis est attendue. Son refus vient après ceux du rôle et du
// périmètre, et après celui de l'état propre à l'action (transition, statut, compte rendu existant), avec deux
// exceptions (choix par défaut, à confirmer) : la clôture (« terminée ») le donne avant d'exiger un compte rendu ou un
// motif, et les heures et le matériel suivent l'ordre de la garde des suites (affaireSuite.ts), qui le donne, à la
// création, avant de lire la saisie ; à l'archivage et à la restauration, avant de lire le coût et le motif ; à la
// correction, après la saisie et avant le coût.
export function refusAffaireAnnulee(consequence: string): string {
  return `L’affaire de cette intervention est annulée : ${consequence}.`;
}

// L'intervention est déjà verrouillée par l'appelant : son affaire (chantierId) ne change pas pendant la lecture.
export async function interventionDAffaireAnnulee(tx: Prisma.TransactionClient, interventionId: string): Promise<boolean> {
  const intervention = await tx.intervention.findUnique({ where: { id: interventionId }, select: { chantierId: true } });
  return affaireAnnulee(tx, intervention?.chantierId ?? null, true);
}
