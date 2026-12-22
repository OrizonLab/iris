import { jourFrancais, joursCivilsEntre } from './dateFormatting';
import { planningDayToIso } from './contractPlanningDate';

// ---------------------------------------------------------------------------
// Échéance de paiement d'une nouvelle facture (lot « paramètres de facturation » ; réponses de Nelson du 13-12-2026 :
// RC-17 « 30jours par defaut mais reste parametrable », QN-4 « avertissement parametrable », seuil vide à
// l'installation). Le délai de paiement par défaut préremplit l'échéance à la date de la facture plus ce délai ; le seuil,
// s'il est réglé, fait afficher un avertissement non bloquant au-delà de ce nombre de jours. Lus par
// GET /api/factures/reglages-paiement ; le serveur exige les deux dates d'une facture saisie, et seule la facturation
// automatique des contrats récurrents (lot K-2a) en déduit l'échéance de ses factures (jour de la facture plus ce délai).
// ---------------------------------------------------------------------------
export type ReglagesPaiement = { delaiPaiementJours: number; seuilEcheancePaiementJours: number | null };

const joursValides = (valeur: unknown) => typeof valeur === 'number' && Number.isInteger(valeur) && valeur >= 0 && valeur <= 365;

/** Réponse de GET /api/factures/reglages-paiement, ou null si elle est illisible (aucun repli sur un délai inventé). */
export function lireReglagesPaiement(donnees: unknown): ReglagesPaiement | null {
  const d = donnees as Partial<ReglagesPaiement> | null;
  if (!d || !joursValides(d.delaiPaiementJours)) return null;
  const seuil = d.seuilEcheancePaiementJours;
  if (seuil !== null && !joursValides(seuil)) return null;
  return { delaiPaiementJours: d.delaiPaiementJours as number, seuilEcheancePaiementJours: seuil ?? null };
}

/** Échéance de paiement préremplie (JJ-MM-AAAA) : la date de la facture plus le délai, en jours civils ; '' si la date de
 * la facture n'est pas une date valide au format JJ-MM-AAAA. */
export function echeancePreremplie(dateFacture: string, delaiPaiementJours: number): string {
  const iso = planningDayToIso(dateFacture.trim());
  if (!iso) return '';
  const jour = new Date(`${iso}T00:00:00Z`);
  jour.setUTCDate(jour.getUTCDate() + delaiPaiementJours);
  return jourFrancais(jour.toISOString().slice(0, 10));
}

const jours = (n: number) => `${n} ${Math.abs(n) <= 1 ? 'jour' : 'jours'}`;

/** Avertissement non bloquant quand l'échéance de paiement tombe strictement plus de `seuil` jours après la date de la
 * facture ; null sans seuil réglé, ou si l'une des deux dates n'est pas valide. */
export function avertissementEcheancePaiement(dateFacture: string, echeance: string, seuil: number | null | undefined): string | null {
  if (seuil === null || seuil === undefined) return null;
  const debut = planningDayToIso(dateFacture.trim());
  const fin = planningDayToIso(echeance.trim());
  if (!debut || !fin) return null;
  const ecart = joursCivilsEntre(debut, fin);
  if (ecart <= seuil) return null;
  return `L’échéance de paiement tombe ${jours(ecart)} après la date de la facture, au-delà du seuil de ${jours(seuil)} réglé par la société. Vérifiez les délais de paiement applicables.`;
}
