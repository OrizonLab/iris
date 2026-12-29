import { Prisma } from '@prisma/client';

// ---------------------------------------------------------------------------
// Barème progressif en décimal exact (lot (i), sous-lot I-2a-2). Chaque tranche de la base du mois est commissionnée à son
// propre taux, comme un barème d'impôt progressif. Calcul en décimal exact sur les plafonds et taux enregistrés (point 3 de
// l'avis de l'expert-comptable du 27-12-2026, #1080 commentaire 8121940476), et non sur des nombres binaires : le barème de
// l'ancien calcul (commissionBaremeProgressif, en flottants, retiré par I-3c-2) n'était pas réutilisé (M11 du cadrage d'I-2a, v2).
// Une base nulle ou négative ne donne rien (barème nul pour S ≤ 0 ou R ≤ 0, choix par défaut, à confirmer).
// ---------------------------------------------------------------------------

export type TrancheExacte = { plafond: Prisma.Decimal | null; taux: Prisma.Decimal };

// Tranches lues du JSON d'une version (plafond null : sans plafond), validées à l'enregistrement (validerBareme). Un élément
// illisible est écarté, comme parseBareme.
export function tranchesExactes(json: unknown): TrancheExacte[] {
  if (!Array.isArray(json)) return [];
  const tranches: TrancheExacte[] = [];
  for (const t of json) {
    if (!t || typeof t !== 'object') continue;
    const { plafond, taux } = t as { plafond?: unknown; taux?: unknown };
    if (typeof taux !== 'number' || !Number.isFinite(taux) || taux < 0) continue;
    if (plafond !== null && plafond !== undefined && (typeof plafond !== 'number' || !Number.isFinite(plafond))) continue;
    tranches.push({ plafond: plafond === null || plafond === undefined ? null : new Prisma.Decimal(String(plafond)), taux: new Prisma.Decimal(String(taux)) });
  }
  return tranches;
}

// Commission exacte (non arrondie) d'une base selon des tranches.
export function commissionExacte(base: Prisma.Decimal, tranches: readonly TrancheExacte[]): Prisma.Decimal {
  let commission = new Prisma.Decimal(0);
  if (base.lte(0)) return commission;
  let plancher = new Prisma.Decimal(0);
  for (const { plafond, taux } of tranches) {
    if (base.lte(plancher)) break;
    const haut = plafond === null ? base : Prisma.Decimal.min(base, plafond);
    if (haut.gt(plancher)) commission = commission.plus(haut.minus(plancher).times(taux).dividedBy(100));
    if (plafond === null) break;
    plancher = plafond;
  }
  return commission;
}

// Arrondi au centime, moitié vers le haut (convention de commun/montants.ts) : appliqué au seul total du mois (B1 du cadrage).
export function auCentime(montant: Prisma.Decimal): Prisma.Decimal {
  return montant.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

// Montant par différence affiché d'une affaire après la fin du contrat (R-1102-4 (b) de l'avis de l'expert-comptable sur #1102,
// cadrage d'I-3, version 2, #1080) : arrondi au centime du total avec l'affaire, moins arrondi du total sans elle, comme le
// complément (R-I2b-2), et plancher à zéro (une perte ne se lit pas comme une somme due par le salarié parti). Dans un
// complément (R-1110-1 de l'avis sur #1110), `dejaVerse` est ce qui est déjà versé pour le mois d'origine (montant arrêté et
// compléments antérieurs) : chaque total est d'abord ramené au complément qu'il donnerait, max(0 ; arrondi − déjà versé).
// Calculé à la lecture, depuis les totaux et la différence exacts, en précision étendue comme le calcul du mois (calcul.ts, Exact),
// au mois ouvert comme au relevé figé, qui n'est pas réécrit.
const Etendu = Prisma.Decimal.clone({ precision: 60 });
export function montantParDifferenceAffiche(totalSans: Prisma.Decimal, difference: Prisma.Decimal, dejaVerse: Prisma.Decimal = new Prisma.Decimal(0)): Prisma.Decimal {
  const positif = (x: Prisma.Decimal) => (x.isNegative() ? new Etendu(0) : x);
  const centime = (x: Prisma.Decimal) => x.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const sans = new Etendu(totalSans.toString());
  const verse = new Etendu(dejaVerse.toString());
  const complementAvec = positif(centime(sans.plus(new Etendu(difference.toString()))).minus(verse));
  const complementSans = positif(centime(sans).minus(verse));
  return new Prisma.Decimal(positif(complementAvec.minus(complementSans)).toString());
}
