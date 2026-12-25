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

// Libellés imprimés : périodicités de l'écran des contrats récurrents (client/src/lib/contratsRecurrents.ts) ; le terme
// échu y est « Échu », écrit ici « à terme échu » dans une phrase.
export const LIBELLES_PERIODICITE_ABONNEMENT: Record<number, string> = { 1: 'mensuelle', 3: 'trimestrielle', 6: 'semestrielle', 12: 'annuelle' };
export const LIBELLES_TERME_ABONNEMENT: Record<string, string> = { A_ECHOIR: 'à échoir', ECHU: 'à terme échu' };

const nombre = (valeur: unknown, decimales: number) => Number(valeur).toLocaleString('fr-FR', { maximumFractionDigits: decimales });
const mois = (n: number) => `${n} mois`;
const PERIODES_CIVILES: Record<number, string> = {
  1: 'mois civils',
  3: 'trimestres civils (janvier à mars, avril à juin, juillet à septembre, octobre à décembre)',
  6: 'semestres civils (janvier à juin, juillet à décembre)',
  12: 'années civiles (janvier à décembre)',
};
const PART_D_UN_MOIS: Record<number, string> = { 1: 'du prix du mois', 3: 'du tiers du prix du trimestre', 6: 'du sixième du prix du semestre', 12: 'du douzième du prix de l’année' };

export type ConditionsImprimables = {
  periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null; reconductionTacite: boolean | null; dureeReconductionMois: number | null;
  preavisMois: number; tauxRemise: unknown; tauxAugmentation: unknown; dateDebutPrevue: Date | null; lignes: { prixPeriodeHt: unknown }[];
};

// Conditions de l'abonnement, une phrase chacune (lot K-5a-1 ; réponse de Nelson du 24-12-2026, « Tout sur le devis, signé ») :
// imprimées sur le PDF et comprises dans le contenu signé (avis de l'expert-comptable sur #1034, V-1034-2 : l'empreinte
// couvre les phrases, et non les seules valeurs). Elles décrivent les règles d'Iris pour un abonnement (augmentation au
// 1er janvier, après douze mois au moins, sur le prix en cours, au centime le plus proche, réponses du 21-12-2026) ; aucune
// n'est une mention légale ; leur rédaction est un choix par défaut, à confirmer par Nelson et à relire par le juriste.
// Périodes et prorata comme l'échéancier (contratsRecurrents/echeancier.ts ; R-1034-2) : périodes sur le calendrier civil
// (blocCivil ; NK-05 en mensuel, réponse « 6, C » du 28-11-2026 au-delà) ; période incomplète au prorata des jours couverts,
// mois par mois (fractionMensuelle : du 15 au 31 mars, 17/31 d'un mois), appliqué au prix de la période (remise ou prix
// saisi compris). Remise (R-1034-1) : jamais attribuée à une ligne dont le prix de période est fixé, qui imprime la sienne.
// Date de début (lot K-5a-2 ; avis de l'expert-comptable sur #1040, R-1040-1) : écrite comme ferme, puisque la conversion
// n'admet qu'elle (réponse de Nelson du 25-12-2026 à R-1034-3, « Date de début obligatoire », pour un particulier).
export function conditionsAbonnementImprimees(abonnement: ConditionsImprimables): string[] {
  const periodicite = abonnement.periodiciteFacturationMois;
  const conditions = [`Facturation ${LIBELLES_PERIODICITE_ABONNEMENT[periodicite] ?? mois(periodicite)}, ${LIBELLES_TERME_ABONNEMENT[abonnement.terme] ?? abonnement.terme}.`];
  if (abonnement.dateDebutPrevue) conditions.push(`Début de l’abonnement : le ${abonnement.dateDebutPrevue.toISOString().slice(0, 10).split('-').reverse().join('-')}.`);
  if (abonnement.dureeEngagementMois === null) conditions.push('Sans engagement de durée.');
  else {
    conditions.push(`Engagement : ${mois(abonnement.dureeEngagementMois)} à compter de la date de début de l’abonnement.`);
    conditions.push(abonnement.reconductionTacite && abonnement.dureeReconductionMois !== null
      ? `Reconduction tacite : par périodes de ${mois(abonnement.dureeReconductionMois)}.`
      : 'Pas de reconduction tacite.');
  }
  conditions.push(abonnement.preavisMois === 0 ? 'Préavis de résiliation : aucun.' : `Préavis de résiliation : ${mois(abonnement.preavisMois)}.`);
  const fixees = abonnement.lignes.filter((ligne) => ligne.prixPeriodeHt !== null && ligne.prixPeriodeHt !== undefined).length;
  if (abonnement.tauxRemise !== null && abonnement.tauxRemise !== undefined && Number(abonnement.tauxRemise) > 0 && fixees < abonnement.lignes.length) {
    conditions.push(fixees === 0
      ? `Remise pour paiement d’avance : ${nombre(abonnement.tauxRemise, 2)} %, comprise dans le prix d’une période.`
      : `Remise pour paiement d’avance : ${nombre(abonnement.tauxRemise, 2)} %, comprise dans le prix d’une période, sauf pour les lignes dont le prix de la période est fixé, qui portent leur propre remise.`);
  }
  conditions.push(Number(abonnement.tauxAugmentation) > 0
    ? `Augmentation annuelle : ${nombre(abonnement.tauxAugmentation, 2)} % du prix en cours, au 1er janvier, après douze mois d’abonnement au moins, au centime le plus proche.`
    : 'Augmentation annuelle : aucune.');
  conditions.push(`Les périodes de facturation suivent le calendrier : ${PERIODES_CIVILES[periodicite] ?? `blocs de ${mois(periodicite)}`}.`);
  conditions.push(`Une période incomplète, la première ou la dernière, est facturée au prorata, mois par mois, des jours couverts rapportés aux jours de chaque mois : du 15 au 31 mars, 17/31 ${PART_D_UN_MOIS[periodicite] ?? 'd’un mois du prix de la période'}.`);
  return conditions;
}
