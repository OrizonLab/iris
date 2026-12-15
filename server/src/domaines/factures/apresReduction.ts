import { centimesDe } from '../contratsRecurrents/facturationCalcul';
import { comparerReperes, type RepereOrdre } from '../reglements/lectureFacture';
import { ventilationFacture } from './metier';

// Totaux dus après la réduction, imprimés sur le PDF d'un avoir (lot « PDF des factures et des avoirs » ; AVO-1 de l'avis de
// l'expert-comptable sur #824, commentaire 7644875654, BOI-TVA-DECLA-30-20-20-20 § 260 : « le montant du total hors taxes et
// de la TVA due après application de la réduction de prix » ; RC-11, réponse de Nelson du 13-12-2026 : « les calculer comme
// difference des mintant figés »).
// Pour chaque taux : le montant figé de la facture d'origine, moins la somme des montants figés de ses avoirs émis jusqu'à
// l'avoir imprimé compris, en centimes entiers (aucun nouvel arrondi : avis sur #824, § 3, exemple E2, 10,01 € et non
// 10,00 €). Les montants figés sont lus par ventilationFacture (ventilation enregistrée, sinon repli sur les lignes), comme le
// plafond des avoirs (routes.ts), qui les rend en nombres ; chaque montant, de deux décimales, est converti en centimes par son
// écriture à deux décimales (centimesDe), conversion exacte sur Decimal(12, 2) : aucune somme ni différence n'est calculée en
// nombres à virgule.
// Ordre d'émission des avoirs (avis sur #824, § 3 : « les avoirs émis, dans l'ordre d'émission ») : instant d'émission
// (emisLe), puis identifiant ; la date de l'avoir ne sert que pour un avoir sans instant d'émission (aucun n'en manque : les
// deux créations le posent, sous le verrou de la facture d'origine). La date seule ne suffit pas : après un changement du
// fuseau de la société (PUT /api/company), un avoir émis plus tard peut porter une date antérieure, et l'ordre du bloc
// « Règlements et avoirs » (date d'abord) lui ferait oublier l'avoir émis avant lui. Un avoir émis plus tard ne change donc
// pas la réimpression d'un avoir antérieur. Tous les taux de la facture d'origine figurent, même à 0,00 € ; un avoir total
// donne des restes nuls (E5).

type MontantsFiges = Parameters<typeof ventilationFacture>[0];
export type AvoirDeLOrigine = MontantsFiges & { id: string; dateEmission: Date; emisLe: Date | null };
export type ResteParTaux = { tauxTva: number; totalHtCentimes: bigint; totalTvaCentimes: bigint };
export type TotauxApresReduction = { parTaux: ResteParTaux[]; totalHtCentimes: bigint; totalTvaCentimes: bigint };

const repere = (avoir: AvoirDeLOrigine): RepereOrdre => ({ date: new Date(avoir.emisLe ?? avoir.dateEmission), instant: null, id: avoir.id });

// null si l'avoir imprimé n'est pas parmi les avoirs lus : aucun bloc plutôt qu'un reste faux.
export function totauxApresReduction(origine: MontantsFiges, avoirs: AvoirDeLOrigine[], avoirId: string): TotauxApresReduction | null {
  const courant = avoirs.find((avoir) => avoir.id === avoirId);
  if (!courant) return null;
  const retenus = avoirs.filter((avoir) => comparerReperes(repere(avoir), repere(courant)) <= 0);
  const restes = new Map<number, ResteParTaux>();
  const reste = (tauxTva: number) => {
    let ligne = restes.get(tauxTva);
    if (!ligne) { ligne = { tauxTva, totalHtCentimes: 0n, totalTvaCentimes: 0n }; restes.set(tauxTva, ligne); }
    return ligne;
  };
  for (const ventilation of ventilationFacture(origine)) {
    const ligne = reste(ventilation.tauxTva);
    ligne.totalHtCentimes += centimesDe(ventilation.totalHt);
    ligne.totalTvaCentimes += centimesDe(ventilation.totalTva);
  }
  // Un taux d'avoir absent de la facture d'origine est refusé à la création de l'avoir ; s'il existait, son reste négatif
  // s'imprimerait au lieu d'être tu.
  for (const avoir of retenus) {
    for (const ventilation of ventilationFacture(avoir)) {
      const ligne = reste(ventilation.tauxTva);
      ligne.totalHtCentimes -= centimesDe(ventilation.totalHt);
      ligne.totalTvaCentimes -= centimesDe(ventilation.totalTva);
    }
  }
  const parTaux = [...restes.values()].sort((a, b) => a.tauxTva - b.tauxTva);
  return {
    parTaux,
    totalHtCentimes: parTaux.reduce((somme, ligne) => somme + ligne.totalHtCentimes, 0n),
    totalTvaCentimes: parTaux.reduce((somme, ligne) => somme + ligne.totalTvaCentimes, 0n),
  };
}
