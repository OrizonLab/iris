import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { FUSEAU_HORAIRE_PAR_DEFAUT } from '../../commun/dates';
import { getCompanySettings } from '../administration/metier';
import { getParametres } from '../parametres/metier';
import { enVigueur, jourDe } from '../plansCommerciaux/metier';
import { auCentime, commissionExacte, tranchesExactes } from './bareme';
import { type AffaireDuMois, type FaitGenerateur, affairesDuMois } from './affaires';
import { bornesMois } from './moisCommission';

// ---------------------------------------------------------------------------
// Calcul des commissions d'un mois, en lecture (lot (i), sous-lot I-2a-2 ; cadrage d'I-2a sur #1080, versions 1 et 2). Réponses
// de Nelson du 27-12-2026 (#1080, commentaires 8116943887 et 8129985425) : plans versionnés (Q-I-1), plan en vigueur à la
// signature du devis (Q-I-2), un jour de coupure (Q-I-3), CA à la commande, marge sinon (Q-I-5), paiement complet (Q-I-6),
// barème du total du mois réparti au prorata (Q-I-14), fin du contrat préavis compris (Q-I-16), plan au fait générateur si aucun
// à la signature (Q-I-17), avoirs partiels seulement (Q-I-18), objectifs du premier jour du mois (Q-I-20).
// - Plan et version d'une affaire : attribution du commercial en vigueur au jour du plan, et version de ce plan en vigueur ce
//   jour-là ; un retrait (attribution sans plan) vaut « sans plan » (M14) ; sans plan ce jour-là, attribution et version en
//   vigueur au jour du fait générateur ; sans plan non plus : affaire listée « sans plan », hors des totaux et des objectifs.
// - Départ (M5) : une affaire dont le fait générateur suit la date de fin du contrat est listée sans montant, hors des totaux et
//   des objectifs ; un mois dont le premier jour suit cette date n'a ni objectif ni prime (suivi compris).
// - Barème : par commercial, base standard totale S et base réduite totale R (Chantier.baremeReduit) des affaires comptées ;
//   chaque version présente applique son barème standard à S et son barème réduit à R, affaires en perte comprises, et en prend
//   la part de ses affaires positives (réponse de Nelson du 28-12-2026 à R-1096-1, « Prorata des affaires positives » ; lecture
//   retenue, à corriger par Nelson si besoin, #1080) : P_v / P, où P est la somme des bases positives du barème et P_v celle
//   des affaires positives de la version ; une affaire en perte n'a aucune part ; S ≤ 0 ou R ≤ 0 : barème nul ; aucun arrondi
//   intermédiaire.
// - Objectifs et primes : version en vigueur pour le commercial le premier jour du mois de commission ; objectif de CA sur la
//   somme des CA nets ; objectif de marge sur S + R, sans effet quand le fait générateur est la commande ; prime de suivi si le
//   mois est marqué (PrimeMensuelleCommercial, même clé). Un objectif nul n'est jamais atteint d'office (comportement actuel).
// - Montant dû : arrondi au centime, moitié vers le haut, du total exact du mois, primes comprises ; parts indicatives non
//   arrondies (B1). Tous les mois sont recalculés à chaque lecture avec les réglages actuels : montants indicatifs, ni arrêtés
//   ni versés en paie avant l'arrêté (I-2b). L'arrêté ne décide pas de la charge à payer, qui suit le fait générateur passé
//   (avis de l'expert-comptable sur #1096, R-1096-2 : BOI-BIC-CHG-40-40-10, § 190).
// ---------------------------------------------------------------------------

export const MENTION_INDICATIVE = 'Montants indicatifs, recalculés à chaque lecture avec les réglages et les données du jour : ils ne sont ni arrêtés ni versés en paie.';
export const AVERTISSEMENT_SANS_FAIT_GENERATEUR = 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.';

type Attribution = { planId: string | null; dateEffet: string };
type Version = {
  id: string; planId: string; dateEffet: string; baremeStandard: Prisma.JsonValue; baremeReduit: Prisma.JsonValue;
  objectifCaMensuel: Prisma.Decimal; primeObjectifCa: Prisma.Decimal; objectifMargeMensuel: Prisma.Decimal; primeObjectifMarge: Prisma.Decimal; primeSuiviAdministratif: Prisma.Decimal;
};

const nombre = (d: Prisma.Decimal) => d.toNumber();
// Montant qui peut être masqué au commercial (base de nature marge, totaux qui en dépendent ; calculRoutes.ts).
const masquable = (d: Prisma.Decimal): number | null => d.toNumber();
const zero = () => new Prisma.Decimal(0);
// Précision du total exact du barème (constat R1 de l'audit des montants) : la somme des parts, chacune arrondie à 20 chiffres
// significatifs, peut tomber juste sous un demi-centime (723,755 € lu 723,75499… €, arrondi à 723,75 €).
const Exact = Prisma.Decimal.clone({ precision: 60 });

// Version appliquée un jour donné : attribution du commercial en vigueur ce jour (avec un plan), puis version de ce plan.
function versionDuJour(attributions: readonly Attribution[], versionsParPlan: ReadonlyMap<string, Version[]>, jour: string): Version | null {
  const attribution = enVigueur(attributions, jour);
  if (!attribution?.planId) return null;
  return enVigueur(versionsParPlan.get(attribution.planId) ?? [], jour);
}

export async function calculerCommissions(cle: string, options: { commercialId?: string } = {}) {
  const [reglages, societe, parametres] = await Promise.all([
    prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commissionFaitGenerateur: true, commissionJourCoupure: true } }),
    getCompanySettings(), getParametres(),
  ]);
  const faitGenerateur = (reglages?.commissionFaitGenerateur ?? null) as FaitGenerateur | null;
  const jourCoupure = reglages?.commissionJourCoupure ?? null;
  const fuseau = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
  const { premierJour, dernierJour } = bornesMois(cle, jourCoupure);
  const entete = { mois: cle, premierJour, dernierJour, reglages: { faitGenerateur, jourCoupure }, indicatif: true, mention: MENTION_INDICATIVE };
  if (!faitGenerateur) return { ...entete, avertissements: [AVERTISSEMENT_SANS_FAIT_GENERATEUR], commerciaux: [] };

  const affaires = await affairesDuMois({ cle, jourCoupure, faitGenerateur, fuseau, parametres, commercialId: options.commercialId });
  // Comptes calculés (M3) : tout commercial d'une affaire du mois ou titulaire d'une attribution, actif ou non.
  const attributionsBrutes = await prisma.attributionPlanCommercial.findMany({
    where: options.commercialId ? { commercialId: options.commercialId } : {}, select: { commercialId: true, planId: true, dateEffet: true },
  });
  const ids = [...new Set([...affaires.map((a) => a.commercialId), ...attributionsBrutes.map((a) => a.commercialId)])];
  if (!ids.length) return { ...entete, avertissements: [], commerciaux: [] };
  const [comptes, versionsBrutes, suivis, plans] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, actif: true, role: true, estCommercial: true, dateFinContrat: true }, orderBy: { name: 'asc' } }),
    prisma.versionPlanCommercial.findMany({ where: { planId: { in: [...new Set(attributionsBrutes.map((a) => a.planId).filter((p): p is string => !!p))] } } }),
    prisma.primeMensuelleCommercial.findMany({ where: { commercialId: { in: ids }, periode: cle, suiviAdministratif: true }, select: { commercialId: true } }),
    prisma.planCommercial.findMany({ select: { id: true, nom: true } }),
  ]);
  const nomPlan = new Map(plans.map((p) => [p.id, p.nom]));
  const versionsParPlan = new Map<string, Version[]>();
  for (const v of versionsBrutes) {
    const liste = versionsParPlan.get(v.planId) ?? [];
    liste.push({ ...v, dateEffet: jourDe(v.dateEffet) });
    versionsParPlan.set(v.planId, liste);
  }
  const attributionsParCompte = new Map<string, Attribution[]>();
  for (const a of attributionsBrutes) {
    const liste = attributionsParCompte.get(a.commercialId) ?? [];
    liste.push({ planId: a.planId, dateEffet: jourDe(a.dateEffet) });
    attributionsParCompte.set(a.commercialId, liste);
  }
  const marques = new Set(suivis.map((s) => s.commercialId));
  const versionLue = (v: Version) => ({ id: v.id, dateEffet: v.dateEffet, plan: { id: v.planId, nom: nomPlan.get(v.planId) ?? '' } });

  const commerciaux = comptes.map((compte) => {
    const attributions = attributionsParCompte.get(compte.id) ?? [];
    const finContrat = compte.dateFinContrat ? jourDe(compte.dateFinContrat) : null;
    const sesAffaires = affaires.filter((a) => a.commercialId === compte.id);
    const comptees: Array<{ affaire: AffaireDuMois; version: Version }> = [];
    const sansMontant: Array<{ affaire: AffaireDuMois; motif: 'SANS_PLAN' | 'APRES_FIN_CONTRAT' }> = [];
    for (const affaire of sesAffaires) {
      if (finContrat && affaire.jourFaitGenerateur > finContrat) { sansMontant.push({ affaire, motif: 'APRES_FIN_CONTRAT' }); continue; }
      const version = versionDuJour(attributions, versionsParPlan, affaire.jourPlan) ?? versionDuJour(attributions, versionsParPlan, affaire.jourFaitGenerateur);
      if (!version) sansMontant.push({ affaire, motif: 'SANS_PLAN' });
      else comptees.push({ affaire, version });
    }
    const S = comptees.filter((c) => !c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
    const R = comptees.filter((c) => c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
    // Barème de chaque version appliqué au total du mois (Q-I-14), mémorisé par version.
    const baremes = new Map<string, { standard: Prisma.Decimal; reduit: Prisma.Decimal }>();
    for (const { version } of comptees) {
      if (baremes.has(version.id)) continue;
      baremes.set(version.id, { standard: commissionExacte(S, tranchesExactes(version.baremeStandard)), reduit: commissionExacte(R, tranchesExactes(version.baremeReduit)) });
    }
    // Poids de la répartition (R-1096-1) : somme des bases positives de chaque barème ; P ≥ S > 0 dès que S > 0.
    const positives = (reduit: boolean) => comptees.filter((c) => c.affaire.baremeReduit === reduit && c.affaire.base.gt(0)).reduce((s, c) => s.plus(c.affaire.base), zero());
    const Pstandard = positives(false), Preduit = positives(true);
    const lignes = comptees.map(({ affaire, version }) => {
      const total = affaire.baremeReduit ? R : S;
      const poids = affaire.baremeReduit ? Preduit : Pstandard;
      const bareme = baremes.get(version.id)!;
      const part = total.gt(0) && affaire.base.gt(0) ? (affaire.baremeReduit ? bareme.reduit : bareme.standard).times(affaire.base).dividedBy(poids) : zero();
      return { affaire, version, part };
    });
    // Total exact du barème (Q-I-14, B1, R-1096-1) : pour chaque barème, la somme des barème_v(total) × base de chaque affaire
    // positive, divisée une seule fois par la somme des bases positives, en précision étendue, et non la somme des parts
    // indicatives (voir Exact).
    const totalBareme = (reduit: boolean, total: Prisma.Decimal, poids: Prisma.Decimal): Prisma.Decimal => {
      if (!total.gt(0)) return new Exact(0);
      return comptees.filter((c) => c.affaire.baremeReduit === reduit && c.affaire.base.gt(0))
        .reduce((s, c) => { const b = baremes.get(c.version.id)!; return s.plus(new Exact(reduit ? b.reduit : b.standard).times(c.affaire.base)); }, new Exact(0))
        .dividedBy(poids);
    };
    const commission = totalBareme(false, S, Pstandard).plus(totalBareme(true, R, Preduit));
    const parVersion = [...new Map(comptees.map((c) => [c.version.id, c.version])).values()].map((v) => {
      const sv = comptees.filter((c) => c.version.id === v.id && !c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
      const rv = comptees.filter((c) => c.version.id === v.id && c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
      const b = baremes.get(v.id)!;
      return {
        version: versionLue(v), baseStandard: masquable(sv), baseReduite: masquable(rv),
        baremeStandardDuTotal: nombre(b.standard), baremeReduitDuTotal: nombre(b.reduit),
        part: nombre(lignes.filter((l) => l.version.id === v.id).reduce((s, l) => s.plus(l.part), zero())),
      };
    });

    // Objectifs et primes : version du premier jour du mois (Q-I-20), sauf départ avant ce jour (M5).
    const versionObjectifs = finContrat && premierJour > finContrat ? null : versionDuJour(attributions, versionsParPlan, premierJour);
    const chiffreAffaires = comptees.reduce((s, c) => s.plus(c.affaire.chiffreAffaires), zero());
    const marge = S.plus(R);
    let primeObjectifCa = zero(), primeObjectifMarge = zero(), primeSuivi = zero();
    let caAtteint = false, margeAtteinte = false;
    if (versionObjectifs) {
      const objCa = new Prisma.Decimal(versionObjectifs.objectifCaMensuel), objMarge = new Prisma.Decimal(versionObjectifs.objectifMargeMensuel);
      caAtteint = objCa.gt(0) && chiffreAffaires.gte(objCa);
      margeAtteinte = faitGenerateur !== 'COMMANDE' && objMarge.gt(0) && marge.gte(objMarge);
      if (caAtteint) primeObjectifCa = new Prisma.Decimal(versionObjectifs.primeObjectifCa);
      if (margeAtteinte) primeObjectifMarge = new Prisma.Decimal(versionObjectifs.primeObjectifMarge);
      if (marques.has(compte.id)) primeSuivi = new Prisma.Decimal(versionObjectifs.primeSuiviAdministratif);
    }
    const totalExact = commission.plus(primeObjectifCa).plus(primeObjectifMarge).plus(primeSuivi);
    const ligneAffaire = (a: AffaireDuMois) => ({
      chantierId: a.chantierId, chantier: a.chantier, devis: a.devis, faitGenerateur: a.faitGenerateur, jourFaitGenerateur: a.jourFaitGenerateur,
      jourPlan: a.jourPlan, nature: a.nature, base: masquable(a.base), avoirsPartielsHt: nombre(a.avoirsPartielsHt), chiffreAffaires: nombre(a.chiffreAffaires),
      bareme: a.baremeReduit ? 'REDUIT' as const : 'STANDARD' as const,
    });
    return {
      commercial: { id: compte.id, name: compte.name, actif: compte.actif },
      superAdmin: compte.role === 'SUPERADMIN',
      dateFinContrat: finContrat,
      lignes: lignes.map((l) => ({ ...ligneAffaire(l.affaire), version: versionLue(l.version), montantIndicatif: nombre(l.part) })),
      sansMontant: sansMontant.map((s) => ({ ...ligneAffaire(s.affaire), motif: s.motif })),
      totaux: { baseStandard: masquable(S), baseReduite: masquable(R), chiffreAffaires: nombre(chiffreAffaires) },
      versions: parVersion,
      objectifs: {
        version: versionObjectifs ? versionLue(versionObjectifs) : null,
        objectifCaMensuel: versionObjectifs ? nombre(new Prisma.Decimal(versionObjectifs.objectifCaMensuel)) : null, caAtteint, primeObjectifCa: nombre(primeObjectifCa),
        objectifMargeMensuel: versionObjectifs ? nombre(new Prisma.Decimal(versionObjectifs.objectifMargeMensuel)) : null, margeAtteinte, primeObjectifMarge: nombre(primeObjectifMarge),
        suiviAdministratif: marques.has(compte.id), primeSuiviAdministratif: nombre(primeSuivi),
      },
      commission: nombre(commission),
      montantDu: nombre(auCentime(totalExact)),
    };
  });
  return { ...entete, avertissements: [], commerciaux };
}
