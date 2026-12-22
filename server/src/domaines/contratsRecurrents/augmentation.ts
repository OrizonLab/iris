import { Prisma } from '@prisma/client';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { PLAFOND_MONTANT, entierDecimal } from '../../commun/montants';
import { ajouterJoursCivils } from '../../commun/dates';
import { arrondiCentimes, texteDecimal } from './remise';

// --- Augmentation annuelle des abonnements (lot (k), K-4) ---
// NK-16, réponse de Nelson du 13-12-2026, mot pour mot : « pour les abonnement et non les financement , un pourcentage a
// parametrer sera dans les parametre. Si 0 pas d'augmentation automatique ». Réponses de Nelson du 21-12-2026 (avis de
// l'expert-comptable avant le code, issue #971) : « Copié sur chaque contrat » (10:09:51 UTC), « 1er janvier, après 12 mois
// au moins » (10:09:55 UTC), « Prix en cours + %, centime proche » (10:10:02 UTC).
// K-4a : le taux des paramètres (Parametres.tauxAugmentationAbonnements, 0 à l'installation) et celui de chaque
// abonnement (ContratRecurrent.tauxAugmentation), copié à la création, modifiable avec un motif et journalisé ; un
// changement du paramètre ne touche aucun contrat existant (réserve R-K4-1 de l'avis). K-4b : calcul et date d'effet, plus bas ;
// pose dans augmentationsPose.ts.

// Bornes : un pourcentage à deux décimales, d'au moins 0 et de moins de 100, comme les remises pour paiement d'avance
// (CHECK en base ; choix par défaut, à confirmer). 0 : aucune augmentation.
export const TAUX_AUGMENTATION_MAX_EXCLU = 100;
export const REFUS_TAUX_AUGMENTATION = 'Le taux d’augmentation annuelle des abonnements doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus (0 : aucune augmentation).';
export const REFUS_TAUX_AUGMENTATION_MAINTENANCE = 'Le taux d’augmentation annuelle ne s’applique qu’à un abonnement, pas à un contrat de maintenance.';

// Taux saisi : toujours renseigné (vide refusé ; 0 dit « aucune augmentation »). Rend null si la saisie est invalide.
export function lireTauxAugmentation(brut: unknown): number | null {
  if (brut === undefined || brut === null || (typeof brut === 'string' && brut.trim() === '')) return null;
  const taux = nombreDecimalNonNegatif(brut, 2, true);
  return taux === null || taux >= TAUX_AUGMENTATION_MAX_EXCLU ? null : taux;
}

export const REFUS_TAUX_AUGMENTATION_INCHANGE = 'Le taux d’augmentation annuelle du contrat est inchangé.';

// --- Calcul et date d'effet (lot K-4b) ---
// Réponses de Nelson du 21-12-2026 : « 1er janvier, après 12 mois au moins » (10:09:55 UTC), « Prix en cours + %, centime
// proche » (10:10:02 UTC) ; à 13:21:39 UTC, « Oui, les huit choix prudents » (commentaire de #971) :
// 1. aucune augmentation rétroactive : pas de date d'effet antérieure au jour où la ligne a été créée, ni au jour du dernier
//    changement de taux du contrat ; une ligne saisie le jour même de la date d'effet n'est pas augmentée ce jour-là (réponse
//    de Nelson du 21-12-2026 à 15:37:45 UTC à la carte « Augmenter le 1er janvier une ligne d'abonnement saisie ce
//    jour-là ? » : « Non, pas le jour de sa saisie », avis de l'expert-comptable sur #976) ;
// 2. délai de douze mois compté ligne par ligne (une ligne issue d'une augmentation repart pour douze mois) ;
// 3. seules les lignes sans date de fin sont augmentées ; aucune augmentation après la fin d'un engagement sans
//    reconduction tacite ;
// 4. période déjà facturée à l'ancien prix : l'augmentation n'est pas posée cette année-là, une alerte le dit ; aucune pièce
//    émise n'est modifiée ;
// 5. pose par une tâche dès le 01-01 et à la création d'une facture d'échéance (l'aperçu calcule sans rien enregistrer) ;
// 6. petit prix que l'arrondi laisse inchangé : aucune augmentation ;
// 7. arrondi au centime le plus proche, demi au-dessus : la hausse peut dépasser le taux d'un demi-centime au plus ;
// 8. pas de nouvelle table : une augmentation clôt la ligne la veille de la date d'effet et en ouvre une nouvelle, avec une
//    entrée au journal du contrat (compte système « Iris (automatique) » quand la tâche la pose).
// Fonctions pures : la pose (augmentationsPose.ts) leur fournit les jours civils lus en base.

// Nouveau prix, en centimes : prix en cours × (1 + taux / 100), arrondi au centime le plus proche, demi au-dessus (choix 7).
// Taux en centièmes de pour cent (2,5 % : 250).
export const prixAugmenteCentimes = (prixCentimes: bigint, tauxCentiemes: bigint): bigint => arrondiCentimes(prixCentimes * (10000n + tauxCentiemes), 10000n);

// Date d'effet d'une année : le 1er janvier.
export const premierJanvier = (annee: number): string => `${String(annee).padStart(4, '0')}-01-01`;
const anneeDe = (jour: string) => Number(jour.slice(0, 4));

// Première année où une ligne commencée le jour `debut` peut être augmentée : le 1er janvier qui suit le premier anniversaire
// de son début, ou cet anniversaire lui-même s'il tombe un 1er janvier (« 1er janvier, après 12 mois au moins », choix 2).
export const premiereAnneeAugmentable = (debut: string): number => anneeDe(debut) + (debut.slice(5) === '01-01' ? 1 : 2);

export type RaisonSansAugmentation = 'RESILIATION' | 'DATE_DE_FIN' | 'FIN_ENGAGEMENT' | 'PERIODE_FACTUREE' | 'PRIX_INCHANGE' | 'PRIX_HORS_LIMITES';
export const MESSAGES_SANS_AUGMENTATION: Record<RaisonSansAugmentation, string> = {
  // Lot K-3a-2a : réponse de Nelson du 22-12-2026, « Non, prix gelé à la résiliation » (texte : choix par défaut, à confirmer).
  RESILIATION: 'Une résiliation est notée sur ce contrat : son prix est gelé, aucune augmentation n’est posée.',
  DATE_DE_FIN: 'Ligne avec une date de fin : elle n’est pas augmentée.',
  FIN_ENGAGEMENT: 'Le contrat s’arrête à la fin de son engagement, sans reconduction tacite : aucune augmentation après cette date.',
  // Texte de l'avis de l'expert-comptable du 21-12-2026 sur #976 (réserve 2 ; BOI-TVA-DECLA-30-20-20-20, § 180).
  PERIODE_FACTUREE: 'Une période qui commence à la date d’effet ou après est déjà facturée à l’ancien prix (facture émise ou brouillon) : l’augmentation n’est pas posée cette année sur cette ligne, toutes ses périodes de l’année restent à l’ancien prix, et l’augmentation suivante partira de ce prix. Si le contrat prévoit l’augmentation et que vous souhaitez l’appliquer, facturez l’écart par une facture distincte qui renvoie à la facture initiale (numéro et date) ; aucune facture émise n’est modifiée.',
  PRIX_INCHANGE: 'L’arrondi au centime laisse le prix inchangé : aucune augmentation.',
  PRIX_HORS_LIMITES: 'Le nouveau prix dépasserait le plus grand montant admis (9 999 999 999,99 €) : aucune augmentation.',
};

export type LignePourAugmentation = {
  id: string; dateDebut: string; dateFin: string | null; prixUnitaireHt: unknown; prixPeriodeHt: unknown;
  // Jour civil de la société où la ligne a été créée (choix 1) et dernier jour facturé de ses échéances non annulées (choix 4).
  jourCreation: string; dernierJourFacture: string | null;
};
export type ContratPourAugmentation = {
  type: string; statut: string; tauxAugmentation: unknown; periodiciteFacturationMois: number;
  // Jour civil du dernier changement de taux (création comprise, choix 1), fin de la facturation sans reconduction (choix 3)
  // et premier jour de la dernière période facturée du contrat (borne de l'ajout d'une ligne, CR-S3).
  jourTauxDepuis: string | null; finFacturation: string | null; premierJourDernierePeriodeFacturee: string | null;
  // Vrai quand une résiliation est notée (lot K-3a-2a) : prix gelé, quel que soit le jour de la demande.
  resiliationNotee?: boolean;
};
export type Augmentation = {
  ligneId: string; dateEffet: string; tauxCentiemes: bigint;
  prixUnitaireCentimes: bigint; nouveauPrixUnitaireCentimes: bigint; prixPeriodeCentimes: bigint | null; nouveauPrixPeriodeCentimes: bigint | null;
};
export type EvaluationAugmentation =
  | { statut: 'DUE'; augmentation: Augmentation }
  | { statut: 'SANS_AUGMENTATION'; raison: RaisonSansAugmentation }
  | { statut: 'NON_CONCERNEE' };

const centimes = (v: unknown) => entierDecimal(texteDecimal(v, 2), 2);
const PLAFOND_CENTIMES = BigInt(Math.round(PLAFOND_MONTANT * 100));
const vide = (v: unknown) => v === null || v === undefined;

// Augmentation d'une ligne à la date d'effet `dateEffet` (un 1er janvier). NON_CONCERNEE : contrat qui n'est pas un
// abonnement actif, taux nul, délai de douze mois non atteint, date d'effet antérieure ou égale au jour de saisie de la ligne,
// ou antérieure au dernier changement de taux (choix 1 et 2). SANS_AUGMENTATION : la ligne serait concernée, mais un choix l'exclut, avec sa
// raison (choix 3, 4 et 6, et plafond des montants), pour l'alerte. DUE : nouveaux prix (choix 7) ; le prix de la période
// saisi à la main est augmenté du même taux, même arrondi, sans dépasser le nouveau prix mensuel × le nombre de mois de la
// période (R-K4-2).
export function evaluerAugmentation(ligne: LignePourAugmentation, contrat: ContratPourAugmentation, dateEffet: string): EvaluationAugmentation {
  if (contrat.type !== 'ABONNEMENT' || contrat.statut !== 'ACTIF' || vide(contrat.tauxAugmentation)) return { statut: 'NON_CONCERNEE' };
  const taux = centimes(contrat.tauxAugmentation);
  if (taux <= 0n) return { statut: 'NON_CONCERNEE' };
  if (anneeDe(dateEffet) < premiereAnneeAugmentable(ligne.dateDebut)) return { statut: 'NON_CONCERNEE' };
  // Ligne : date d'effet postérieure au jour de sa saisie (le jour même exclu, réponse du 21-12-2026 à 15:37:45 UTC) ; taux :
  // date d'effet au plus tôt le jour de son dernier changement (la question ne portait que sur la ligne).
  if (dateEffet <= ligne.jourCreation || (contrat.jourTauxDepuis !== null && dateEffet < contrat.jourTauxDepuis)) return { statut: 'NON_CONCERNEE' };
  if (ligne.dateFin !== null) return ligne.dateFin >= dateEffet ? { statut: 'SANS_AUGMENTATION', raison: 'DATE_DE_FIN' } : { statut: 'NON_CONCERNEE' };
  // Prix gelé dès qu'une résiliation est notée (« Non, prix gelé à la résiliation ») : la tâche, la création d'une facture,
  // l'aperçu, l'échéancier et la liste des augmentations à venir suivent cette évaluation. Les augmentations déjà posées restent.
  if (contrat.resiliationNotee) return { statut: 'SANS_AUGMENTATION', raison: 'RESILIATION' };
  if (contrat.finFacturation !== null && dateEffet > contrat.finFacturation) return { statut: 'SANS_AUGMENTATION', raison: 'FIN_ENGAGEMENT' };
  if ((ligne.dernierJourFacture !== null && ligne.dernierJourFacture >= dateEffet)
    || (contrat.premierJourDernierePeriodeFacturee !== null && contrat.premierJourDernierePeriodeFacturee > dateEffet)) {
    return { statut: 'SANS_AUGMENTATION', raison: 'PERIODE_FACTUREE' };
  }
  const prix = centimes(ligne.prixUnitaireHt);
  const nouveauPrix = prixAugmenteCentimes(prix, taux);
  const prixPeriode = vide(ligne.prixPeriodeHt) ? null : centimes(ligne.prixPeriodeHt);
  let nouveauPrixPeriode: bigint | null = null;
  if (prixPeriode !== null) {
    const plafond = nouveauPrix * BigInt(contrat.periodiciteFacturationMois);
    const augmente = prixAugmenteCentimes(prixPeriode, taux);
    nouveauPrixPeriode = augmente > plafond ? plafond : augmente;
  }
  if (nouveauPrix === prix && (prixPeriode === null || nouveauPrixPeriode === prixPeriode)) return { statut: 'SANS_AUGMENTATION', raison: 'PRIX_INCHANGE' };
  // Borne d'intégrité, et non règle métier : un prix au-delà du plafond des montants (colonnes DECIMAL(12,2) des prix d'une
  // ligne) ne s'enregistre pas ; la ligne garde son prix, avec une alerte (texte : choix par défaut, à confirmer).
  if (nouveauPrix > PLAFOND_CENTIMES || (nouveauPrixPeriode !== null && nouveauPrixPeriode > PLAFOND_CENTIMES)) return { statut: 'SANS_AUGMENTATION', raison: 'PRIX_HORS_LIMITES' };
  return { statut: 'DUE', augmentation: {
    ligneId: ligne.id, dateEffet, tauxCentiemes: taux, prixUnitaireCentimes: prix, nouveauPrixUnitaireCentimes: nouveauPrix,
    prixPeriodeCentimes: prixPeriode, nouveauPrixPeriodeCentimes: nouveauPrixPeriode,
  } };
}

// Lignes du contrat telles qu'elles seront une fois posées les augmentations dues : la ligne augmentée close la veille de la
// date d'effet, et une ligne nouvelle (identifiant provisoire « augmentation:… ») qui la reprend au nouveau prix. Sert à
// l'aperçu de la facture et à l'échéancier, qui montrent sans rien enregistrer ce que la création posera (B1 du contrôle de
// cohérence avant le code : sans elle, l'aperçu et la création ne rendraient pas le même total).
export const PREFIXE_LIGNE_AUGMENTEE = 'augmentation:';
export function lignesAvecAugmentations<L extends { id: string; ordre: number; dateFin: Date | string | null; prixUnitaireHt: unknown; prixPeriodeHt?: unknown; dateDebut: Date | string }>(
  lignes: L[], augmentations: Augmentation[],
): L[] {
  if (!augmentations.length) return lignes;
  const parLigne = new Map(augmentations.map((a) => [a.ligneId, a]));
  let ordre = lignes.reduce((m, l) => Math.max(m, l.ordre), -1);
  const ajoutees: L[] = [];
  const lues = lignes.map((ligne) => {
    const a = parLigne.get(ligne.id);
    if (!a) return ligne;
    ordre += 1;
    ajoutees.push({
      ...ligne, id: `${PREFIXE_LIGNE_AUGMENTEE}${ligne.id}`, ordre, dateDebut: new Date(`${a.dateEffet}T00:00:00.000Z`), dateFin: null,
      prixUnitaireHt: new Prisma.Decimal(texteCentimes(a.nouveauPrixUnitaireCentimes)),
      prixPeriodeHt: a.nouveauPrixPeriodeCentimes === null ? null : new Prisma.Decimal(texteCentimes(a.nouveauPrixPeriodeCentimes)),
    });
    return { ...ligne, dateFin: new Date(`${veille(a.dateEffet)}T00:00:00.000Z`) };
  });
  return [...lues, ...ajoutees];
}
export const texteCentimes = (c: bigint): string => `${c / 100n}.${String(c % 100n).padStart(2, '0')}`;
export const veille = (jour: string): string => ajouterJoursCivils(jour, -1);
