import { totauxPiece } from '../../commun/montants';
import { prixAffichesLigne } from '../contratsRecurrents/remise';

// Prix de l'abonnement porté par un devis (lot K-5a-1 ; réponses de Nelson du 24-12-2026, issue #1033 : « Tout sur le
// devis, signé », « Non, total et acompte à part »). Fonctions pures, sans base : l'écran (par l'API), le PDF et le contenu
// signé lisent les mêmes chiffres.
//
// Chaque ligne est chiffrée comme une ligne d'un contrat récurrent d'abonnement (contratsRecurrents/remise.ts,
// prixAffichesLigne) : prix mensuel de base (quantité × prix mensuel, au centime), prix d'une période entière (remise du
// devis ou prix de période saisi compris, un seul arrondi) et équivalent mensuel. Les totaux suivent la règle d'une facture
// d'échéance (avis de l'expert-comptable avant le code, R-K5-2) : somme des lignes au centime, TVA arrondie sur la base HT
// cumulée de chaque taux (commun/montants.ts, totauxPiece), jamais le total mensuel multiplié par le nombre de mois. Une
// facture d'une période entière de l'abonnement converti portera donc les mêmes montants que le total de la période.

export type ConditionsPrixAbonnement = { periodiciteFacturationMois: number; terme: string; tauxRemise: unknown };
export type LignePrixAbonnement = { quantite: unknown; prixUnitaireHt: unknown; prixPeriodeHt: unknown; tauxTva: unknown };
export type TotauxAbonnement = { totalHt: number; totalTva: number; totalTtc: number };
export type PrixAbonnementDevis<L> = {
  lignes: (L & { prixMensuelBase: number; prixPeriode: number; equivalentMensuel: number; remiseAffichee: number | null })[];
  // Total d'un mois au prix de base, avant remise.
  mensuel: TotauxAbonnement;
  // Total d'une période entière de facturation (un mois en mensuel), remise ou prix de période saisi compris.
  periode: TotauxAbonnement;
};

export function prixAbonnementDevis<L extends LignePrixAbonnement>(abonnement: ConditionsPrixAbonnement & { lignes: L[] }): PrixAbonnementDevis<L> {
  const contrat = { type: 'ABONNEMENT', terme: abonnement.terme, periodiciteFacturationMois: abonnement.periodiciteFacturationMois, tauxRemise: abonnement.tauxRemise };
  const lignes = abonnement.lignes.map((ligne) => {
    const prix = prixAffichesLigne({ quantite: ligne.quantite, prixUnitaireHt: ligne.prixUnitaireHt, prixPeriodeHt: ligne.prixPeriodeHt, periodePrix: 'MOIS' }, contrat);
    // Une ligne d'abonnement « par mois » a toujours ses trois chiffres ; seule la remise affichée peut manquer (base nulle).
    return { ...ligne, prixMensuelBase: prix.prixMensuelBase ?? 0, prixPeriode: prix.prixPeriode ?? 0, equivalentMensuel: prix.equivalentMensuel ?? 0, remiseAffichee: prix.remiseAffichee };
  });
  return {
    lignes,
    mensuel: totauxPiece(lignes.map((ligne) => ({ tauxTva: ligne.tauxTva, totalHt: ligne.prixMensuelBase }))),
    periode: totauxPiece(lignes.map((ligne) => ({ tauxTva: ligne.tauxTva, totalHt: ligne.prixPeriode }))),
  };
}

// Libellés imprimés (mêmes mots que l'écran des contrats récurrents, client/src/lib/contratsRecurrents.ts).
export const LIBELLES_PERIODICITE_ABONNEMENT: Record<number, string> = { 1: 'mensuelle', 3: 'trimestrielle', 6: 'semestrielle', 12: 'annuelle' };
export const LIBELLES_TERME_ABONNEMENT: Record<string, string> = { A_ECHOIR: 'à échoir', ECHU: 'à terme échu' };
