import { entierDecimal } from '../../commun/montants';
import { DESIGNATION_MAX, centimesDe, eurosDe, jourFr, lendemain } from './facturationCalcul';

// Calcul pur de l'avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (lot K-3a-2b ; R-K3-4,
// « facturé moins dû recalculé » ; conditions 1 à 7 de l'avis de l'expert-comptable sur #1010 et réserves RC-1 à RC-5 de son
// avis sur le cadrage, du 23-12-2026). Montants au centime, en entiers exacts.
//
// - Dû de chaque échéance au-delà de la date d'effet : montant HT de la même ligne, dans la même période, de l'échéancier
//   recalculé avec la résiliation (calculé par l'appelant ; 0 si la ligne ou la période en est absente). Crédit brut de la
//   ligne : net figé − dû.
// - À chaque taux t qui porte un crédit brut C(t) > 0 (RC-1, RC-3) : R_ht(t) et R_tva(t), HT et TVA restant sur la facture
//   après tous ses avoirs déjà émis ; D(t), HT des avoirs désignés par la personne comme crédit de cette part (aucun par
//   défaut) ; HT de l'avoir(t) = max(0 ; min(C(t) − D(t) ; R_ht(t))) ; TVA de l'avoir(t) = R_tva(t) − TVA de
//   (R_ht(t) − HT de l'avoir(t)), arrondie une fois par taux comme une facture. La facture diminuée de tous ses avoirs égale
//   alors une facture du reste. Sans avoir antérieur : HT = C(t) et TVA = TVA facturée − TVA du dû.
// - Cas résiduels (RC-2), jamais refusés : HT > 0 et TVA < 0, TVA ramenée à 0,00 € ; HT nul, taux hors de l'avoir (pas de
//   pièce de TVA seule, reliquat noté).
// - Imputation de la réduction (RC-4) : la part due aux avoirs désignés d'abord sur les lignes de même nature que les leurs,
//   au même taux, puis dans l'ordre des lignes ; la part due au plafond d'abord sur la nature des avoirs non désignés.
// - Désignation de la ligne d'avoir (QD de l'avis) : « <désignation de la ligne de la facture> : part du JJ-MM-AAAA au
//   JJ-MM-AAAA, après la date d'effet de la résiliation (JJ-MM-AAAA) », suivie, sur une ligne réduite, de la déduction ou du
//   plafond nommant les avoirs ; seule la désignation recopiée se tronque (« … »), pour tenir en 500 caractères. Unité : celle de
//   la ligne de la facture (« période », FE-2b Q4 A), dont le code (BT-130) se tire de la correspondance, comme pour tout avoir ;
//   sans elle, le contrôle de la facture électronique activé refuserait l'avoir pour un manque propre (FE-2d-3b), et l'avoir
//   partiel saisi étant bloqué, la part ne se créditerait plus (QD 4 de l'avis sur le cadrage : « reprendre l'unité de la ligne
//   d'échéance »).

export type LigneFactureACrediter = { id: string; ordre: number; designation: string; nature: string; tauxTva: unknown; unite: string | null };
export type EcheanceACrediter = { echeanceId: string; factureLigneId: string; debut: string; fin: string; montantHt: unknown; duHt: unknown };
export type AvoirAnterieur = {
  id: string; numero: string | null; dateEmission: string;
  ventilation: { tauxTva: unknown; totalHt: unknown; totalTva: unknown }[];
  lignes: { tauxTva: unknown; nature: string; totalHt: unknown }[];
};
export type EntreeAvoirResiliation = {
  effet: string;
  // Terme de l'engagement facturé jusqu'au terme (lot K-3a-3a) : la part créditée est celle qui le suit ; null sinon.
  terme?: string | null;
  lignesFacture: LigneFactureACrediter[];
  ventilationFacture: { tauxTva: unknown; totalHt: unknown; totalTva: unknown }[];
  echeances: EcheanceACrediter[];
  avoirsAnterieurs: AvoirAnterieur[];
  designes: string[];
};
export type LigneAvoirResiliation = {
  ordre: number; designation: string; nature: string; quantite: number; prixUnitaireHt: number; tauxTva: number; totalHt: number; unite: string | null; echeanceId: string;
};
// duHt : dû retenu, plafonné au montant figé de l'échéance ; duRecalculeHt : dû recalculé par l'échéancier, gardé pour la trace
// (R-1012-1 de l'avis de l'expert-comptable sur #1012).
export type CreditEcheance = { echeanceId: string; duHt: number; duRecalculeHt: number; creditBrutHt: number; crediteHt: number; ligneAvoir: number | null };
export type TauxAvoirResiliation = {
  tauxTva: number; creditBrutHt: number; duHt: number; designeHt: number; resteHt: number; resteTva: number;
  totalHt: number; totalTva: number; tvaRameneeAZero: boolean; horsAvoir: boolean; reliquatTva: number;
};
export type ResultatAvoirResiliation = {
  lignes: LigneAvoirResiliation[];
  ventilationTva: { tauxTva: number; totalHt: number; totalTva: number; totalTtc: number }[];
  totalHt: number; totalTva: number; totalTtc: number;
  credits: CreditEcheance[];
  taux: TauxAvoirResiliation[];
  sansAvoir: boolean;
};

export class AvoirResiliationIncalculable extends Error {}

// TVA d'une base au centime, à un taux en pourcentage (trois décimales au plus), arrondie au centime le plus proche (demi
// vers le haut), comme tvaDuTaux (commun/montants.ts) pour une facture.
export function tvaCentimes(baseCentimes: bigint, taux: number): bigint {
  if (baseCentimes <= 0n) return 0n;
  return (baseCentimes * entierDecimal(taux, 3) + 50000n) / 100000n;
}

const tauxCle = (taux: unknown) => Number(taux);
const max0 = (a: bigint) => (a > 0n ? a : 0n);
const minB = (a: bigint, b: bigint) => (a < b ? a : b);

// Numéros des avoirs, à la française : « de l'avoir n° A2026-0001 du 05-03-2026 » ou « des avoirs n° …, n° … ».
function avoirsNommes(avoirs: AvoirAnterieur[], article: 'de' | 'le' | 'sans'): string {
  const noms = avoirs.map((a) => `n° ${a.numero ?? '—'} du ${jourFr(a.dateEmission)}`);
  const un = avoirs.length === 1;
  if (article === 'sans') return un ? `avoir ${noms[0]}` : `avoirs ${noms.join(', ')}`;
  if (article === 'le') return un ? `l’avoir ${noms[0]}` : `les avoirs ${noms.join(', ')}`;
  return un ? `de l’avoir ${noms[0]}` : `des avoirs ${noms.join(', ')}`;
}

// Réduction imputée sur les lignes d'un taux : d'abord, nature par nature, à hauteur de ce que portent les avoirs de cette
// nature (RC-4), dans l'ordre des lignes ; le reste dans l'ordre des lignes. Rend la part réduite de chaque ligne.
function imputer(lignes: { cle: string; nature: string; credit: bigint }[], montant: bigint, parNature: Map<string, bigint>): Map<string, bigint> {
  const reduit = new Map<string, bigint>();
  let reste = montant;
  const reduire = (ligne: { cle: string; credit: bigint }, plafond: bigint) => {
    const deja = reduit.get(ligne.cle) ?? 0n;
    const part = minB(minB(ligne.credit - deja, plafond), reste);
    if (part <= 0n) return 0n;
    reduit.set(ligne.cle, deja + part);
    reste -= part;
    return part;
  };
  for (const [nature, enNature] of [...parNature.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    let pourNature = minB(enNature, reste);
    for (const ligne of lignes) {
      if (pourNature <= 0n || reste <= 0n) break;
      if (ligne.nature === nature) pourNature -= reduire(ligne, pourNature);
    }
  }
  for (const ligne of lignes) {
    if (reste <= 0n) break;
    reduire(ligne, reste);
  }
  return reduit;
}

// HT par nature des lignes de ces avoirs, au taux donné.
function htParNature(avoirs: AvoirAnterieur[], taux: number): Map<string, bigint> {
  const parNature = new Map<string, bigint>();
  for (const avoir of avoirs) {
    for (const ligne of avoir.lignes) {
      if (tauxCle(ligne.tauxTva) !== taux) continue;
      parNature.set(ligne.nature, (parNature.get(ligne.nature) ?? 0n) + centimesDe(ligne.totalHt));
    }
  }
  return parNature;
}

const ventilationAuTaux = (ventilation: { tauxTva: unknown; totalHt: unknown; totalTva: unknown }[], taux: number) => {
  const v = ventilation.find((x) => tauxCle(x.tauxTva) === taux);
  return { ht: v ? centimesDe(v.totalHt) : 0n, tva: v ? centimesDe(v.totalTva) : 0n };
};

// Désignation de la ligne d'avoir, tronquée sur la seule désignation recopiée. Avec la facturation jusqu'au terme (lot
// K-3a-3a ; § 7 de l'avis sur le cadrage) : « <ligne> : part du JJ-MM-AAAA au JJ-MM-AAAA, après le terme de l'engagement
// (JJ-MM-AAAA) ».
export function designationLigneAvoirResiliation(designation: string, debut: string, fin: string, effet: string, suffixe: string, terme: string | null = null): string {
  const borne = terme ?? effet;
  const credite = debut > borne ? debut : lendemain(borne);
  const apres = terme ? `après le terme de l’engagement (${jourFr(terme)})` : `après la date d’effet de la résiliation (${jourFr(effet)})`;
  const suite = ` : part du ${jourFr(credite)} au ${jourFr(fin)}, ${apres}${suffixe}`;
  const place = DESIGNATION_MAX - suite.length;
  if (place < 2) throw new AvoirResiliationIncalculable('La désignation de la ligne d’avoir dépasserait 500 caractères.');
  const tete = designation.length > place ? `${designation.slice(0, place - 1)}…` : designation;
  return `${tete}${suite}`;
}

export function calculerAvoirResiliation(entree: EntreeAvoirResiliation): ResultatAvoirResiliation {
  const lignesParId = new Map(entree.lignesFacture.map((l) => [l.id, l]));
  const designes = new Set(entree.designes);
  const avoirsDesignes = entree.avoirsAnterieurs.filter((a) => designes.has(a.id));
  const avoirsNonDesignes = entree.avoirsAnterieurs.filter((a) => !designes.has(a.id));
  const echeances = entree.echeances.map((e) => {
    const ligne = lignesParId.get(e.factureLigneId);
    if (!ligne) throw new AvoirResiliationIncalculable('Une échéance ne correspond à aucune ligne de la facture.');
    const figee = centimesDe(e.montantHt);
    // Dû plafonné au montant figé (R-1012-1 de l'avis de l'expert-comptable sur #1012) : une échéance qui porte une régularisation
    // négative (dernière période de l'année d'une ligne à prix annuel facturée par mois, trimestre ou semestre) peut valoir moins
    // que le dû recalculé de la période raccourcie. Rien n'est alors à créditer sur cette ligne, et Iris ne refacture pas l'écart :
    // le dû retenu est le montant figé, le dû recalculé reste dans la trace. Un refus laisserait la part des autres lignes, et la
    // clôture, sans issue.
    const duRecalcule = centimesDe(e.duHt);
    const du = duRecalcule > figee ? figee : duRecalcule;
    return { ...e, ligne, taux: tauxCle(ligne.tauxTva), figee, du, duRecalcule, brut: figee - du, reduitD: 0n, reduitP: 0n };
  }).sort((a, b) => a.ligne.ordre - b.ligne.ordre);

  const tauxAvecCredit = [...new Set(echeances.filter((e) => e.brut > 0n).map((e) => e.taux))].sort((a, b) => a - b);
  const tauxCalcules: TauxAvoirResiliation[] = [];
  const ventilationTva: ResultatAvoirResiliation['ventilationTva'] = [];
  for (const taux of tauxAvecCredit) {
    const auTaux = echeances.filter((e) => e.taux === taux);
    const credit = auTaux.reduce((s, e) => s + e.brut, 0n);
    const du = auTaux.reduce((s, e) => s + e.du, 0n);
    const facture = ventilationAuTaux(entree.ventilationFacture, taux);
    const anterieurs = entree.avoirsAnterieurs.map((a) => ventilationAuTaux(a.ventilation, taux));
    const resteHt = facture.ht - anterieurs.reduce((s, a) => s + a.ht, 0n);
    const resteTva = facture.tva - anterieurs.reduce((s, a) => s + a.tva, 0n);
    const designeHt = avoirsDesignes.reduce((s, a) => s + ventilationAuTaux(a.ventilation, taux).ht, 0n);
    const ht = max0(minB(credit - designeHt, resteHt));
    let tva = ht > 0n ? resteTva - tvaCentimes(resteHt - ht, taux) : 0n;
    const tvaRameneeAZero = ht > 0n && tva < 0n;
    if (tvaRameneeAZero) tva = 0n;
    const reliquatTva = ht > 0n ? 0n : resteTva - tvaCentimes(max0(resteHt), taux);
    // Réduction des lignes : désignation d'abord, plafond ensuite (RC-4).
    const reductionD = minB(designeHt, credit);
    const reductionP = max0(credit - reductionD - ht);
    const lignesTaux = auTaux.map((e) => ({ cle: e.echeanceId, nature: e.ligne.nature, credit: e.brut }));
    const parD = imputer(lignesTaux, reductionD, htParNature(avoirsDesignes, taux));
    const apresD = lignesTaux.map((l) => ({ ...l, credit: l.credit - (parD.get(l.cle) ?? 0n) }));
    const parP = imputer(apresD, reductionP, htParNature(avoirsNonDesignes, taux));
    for (const e of auTaux) {
      e.reduitD = parD.get(e.echeanceId) ?? 0n;
      e.reduitP = parP.get(e.echeanceId) ?? 0n;
    }
    tauxCalcules.push({
      tauxTva: taux, creditBrutHt: eurosDe(credit), duHt: eurosDe(du), designeHt: eurosDe(designeHt), resteHt: eurosDe(resteHt), resteTva: eurosDe(resteTva),
      totalHt: eurosDe(ht), totalTva: eurosDe(tva), tvaRameneeAZero, horsAvoir: ht === 0n, reliquatTva: eurosDe(reliquatTva),
    });
    if (ht > 0n) ventilationTva.push({ tauxTva: taux, totalHt: eurosDe(ht), totalTva: eurosDe(tva), totalTtc: eurosDe(ht + tva) });
  }

  const lignes: LigneAvoirResiliation[] = [];
  const credits: CreditEcheance[] = [];
  const horsAvoir = new Set(tauxCalcules.filter((t) => t.horsAvoir).map((t) => t.tauxTva));
  for (const e of echeances) {
    const credite = horsAvoir.has(e.taux) ? 0n : max0(e.brut - e.reduitD - e.reduitP);
    let ligneAvoir: number | null = null;
    if (credite > 0n) {
      const designesAuTaux = avoirsDesignes.filter((a) => ventilationAuTaux(a.ventilation, e.taux).ht > 0n);
      const nonDesignesAuTaux = avoirsNonDesignes.filter((a) => ventilationAuTaux(a.ventilation, e.taux).ht > 0n);
      const suffixe = `${e.reduitD > 0n && designesAuTaux.length ? `, déduction faite ${avoirsNommes(designesAuTaux, 'de')}` : ''}${e.reduitP > 0n && nonDesignesAuTaux.length ? `, dans la limite du montant restant à créditer sur la facture (${avoirsNommes(nonDesignesAuTaux, 'sans')} déjà émis)` : ''}`;
      ligneAvoir = lignes.length;
      lignes.push({
        ordre: ligneAvoir, designation: designationLigneAvoirResiliation(e.ligne.designation, e.debut, e.fin, entree.effet, suffixe, entree.terme ?? null), nature: e.ligne.nature,
        quantite: 1, prixUnitaireHt: eurosDe(credite), tauxTva: e.taux, totalHt: eurosDe(credite), unite: e.ligne.unite, echeanceId: e.echeanceId,
      });
    }
    credits.push({ echeanceId: e.echeanceId, duHt: eurosDe(e.du), duRecalculeHt: eurosDe(e.duRecalcule), creditBrutHt: eurosDe(e.brut), crediteHt: eurosDe(credite), ligneAvoir });
  }
  const totalHtC = ventilationTva.reduce((s, v) => s + centimesDe(v.totalHt), 0n);
  const totalTvaC = ventilationTva.reduce((s, v) => s + centimesDe(v.totalTva), 0n);
  return {
    lignes, ventilationTva, totalHt: eurosDe(totalHtC), totalTva: eurosDe(totalTvaC), totalTtc: eurosDe(totalHtC + totalTvaC),
    credits, taux: tauxCalcules, sansAvoir: lignes.length === 0,
  };
}

// Trace au journal de la facture d'origine (RC-5 ; QB) : période et date d'effet, par taux le dû et le crédit brut, la cause
// d'un crédit sans avoir, la TVA ramenée à 0,00 € ou le reliquat d'un taux hors de l'avoir, et les avoirs désignés.
export function traceAvoirResiliation(entree: { numeroFacture: string | null; periodes: { debut: string; fin: string }[]; effet: string; terme?: string | null; numeroAvoir: string | null; designes: AvoirAnterieur[] }, resultat: ResultatAvoirResiliation): string {
  const euros = (v: number) => `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const periodes = [...new Set(entree.periodes.map((p) => `du ${jourFr(p.debut)} au ${jourFr(p.fin)}`))].join(', ');
  // Avec la facturation jusqu'au terme (lot K-3a-3a ; § 2.6 de l'avis sur le cadrage) : la trace cite le terme et la date d'effet.
  const terme = entree.terme ?? null;
  const tete = entree.numeroAvoir
    ? `Avoir de résiliation ${entree.numeroAvoir} de la facture ${entree.numeroFacture ?? ''} (part après le ${jourFr(terme ?? entree.effet)}${terme ? `, terme de l’engagement ; résiliation au ${jourFr(entree.effet)}` : ''})`
    : terme
      ? `Part après le terme de l’engagement (${jourFr(terme)} ; résiliation au ${jourFr(entree.effet)}) de la facture ${entree.numeroFacture ?? ''} notée créditée sans avoir`
      : `Part après la date d’effet de la résiliation (${jourFr(entree.effet)}) de la facture ${entree.numeroFacture ?? ''} notée créditée sans avoir`;
  const parTaux = resultat.taux.map((t) => {
    const suite = t.horsAvoir ? ` ; rien à créditer${t.reliquatTva !== 0 ? `, écart de TVA restant ${euros(t.reliquatTva)}` : ''}` : t.tvaRameneeAZero ? ' ; TVA ramenée à 0,00 €' : '';
    return `TVA ${String(t.tauxTva).replace('.', ',')} % : dû ${euros(t.duHt)}, crédit brut ${euros(t.creditBrutHt)}, crédité ${euros(t.totalHt)} HT et ${euros(t.totalTva)} de TVA${suite}`;
  });
  // Dû recalculé supérieur au montant figé (R-1012-1) : dû retenu = montant figé, dit dans la trace.
  const plafonnes = resultat.credits.filter((c) => c.duRecalculeHt > c.duHt)
    .map((c) => `dû recalculé ${euros(c.duRecalculeHt)} supérieur au montant facturé ${euros(c.duHt)} : rien à créditer sur cette ligne`);
  const cause = resultat.sansAvoir
    ? (resultat.taux.length === 0 ? (plafonnes.length ? 'cause : dû recalculé supérieur au montant facturé' : 'cause : montant facturé au-delà de la date d’effet nul') : entree.designes.length ? `cause : part déjà couverte par ${avoirsNommes(entree.designes, 'le')}` : 'cause : reste de la facture nul')
    : (entree.designes.length ? `avoirs désignés : ${entree.designes.map((a) => a.numero ?? '—').join(', ')}` : '');
  return [tete, `période ${periodes}`, ...parTaux, ...plafonnes, cause].filter(Boolean).join(' ; ');
}
