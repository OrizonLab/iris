import { Prisma, type RegularisationCommission } from '@prisma/client';
import { prisma } from '../../db';
import { FUSEAU_HORAIRE_PAR_DEFAUT, aujourdHuiEntreprise } from '../../commun/dates';
import { getCompanySettings } from '../administration/metier';
import { getParametres } from '../parametres/metier';
import { enVigueur, jourDe } from '../plansCommerciaux/metier';
import { auCentime, commissionExacte, montantParDifferenceAffiche, tranchesExactes } from './bareme';
import { type AffaireDuMois, type AffaireTardive, type FaitGenerateur, affairesDuMois } from './affaires';
import { type ArreteResume, MENTION_REPUTE_ARRETE, bornesMoisOuvert, dernierJourArrete, moisDeLAffaire, moisDeTransition, moisOrigineTardive, moisOuvert, statutMois } from './arretes';
import { type ComplementExact, complementsDuMois, origineDesTardives } from './complements';
import { AIDE_REGULARISATION_NEGATIVE, regularisationLue, regularisationsOuvertes, totalRegularisations } from './regularisations';
import { type ContratCompte, type ContratSansMontant, MOTIFS_LEVABLES, commissionDuContrat, contratsDuMois, contratsTardifs, estCompte, exclusParRetractation, reglageDuType } from './contrats';
import { moisDuJour } from './moisCommission';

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
//   arrondies (B1). Un mois non arrêté est recalculé à chaque lecture avec les réglages actuels : montants indicatifs, ni
//   arrêtés ni versés en paie. L'arrêté ne décide pas de la charge à payer, qui suit le fait générateur passé (avis de
//   l'expert-comptable sur #1096, R-1096-2 : BOI-BIC-CHG-40-40-10, § 190).
// - Mois arrêtés (I-2b-1, arretes.ts) : un mois arrêté se lit figé (releve.ts) ; un mois antérieur au premier arrêté est
//   réputé arrêté, sans relevé ; le premier mois ouvert commence le lendemain du dernier jour arrêté ; une affaire figée ne
//   compte plus ; une affaire tardive est payée au premier mois ouvert par le complément de son mois d'origine (I-2b-2b,
//   complements.ts).
// - Montant par différence (R-1096-3, méthode de l'avis de l'expert-comptable sur #1096) : pour une affaire listée après la
//   date de fin du contrat, avec une version applicable, total exact du mois recalculé avec l'affaire, moins le même sans elle.
// - Contrats récurrents (I-4b-1, contrats.ts) : la commission de chaque contrat signé dans le mois, arrondie au centime, s'ajoute au
//   montant dû, hors barème, hors objectifs et hors du total exact des affaires (règles 8 et 9 du cadrage d'I-4, version 2) ; les
//   contrats sans signature sont listés au mois de commission du jour (premier mois ouvert s'il le dépasse). Depuis I-4b-2a : un
//   contrat compté à un arrêté n'est plus lu ; au premier mois ouvert, les contrats tardifs (signés dans un mois arrêté ou réputé
//   arrêté, jamais comptés) s'ajoutent avec leur mois d'origine (contratsTardifs). L'état à une date les lit depuis le sous-lot
//   I-4b-3 (etatContrats.ts), avec ses propres règles de retenue.
// ---------------------------------------------------------------------------

export const MENTION_INDICATIVE = 'Montants indicatifs, recalculés à chaque lecture avec les réglages et les données du jour : ils ne sont ni arrêtés ni versés en paie.';
export const AVERTISSEMENT_SANS_FAIT_GENERATEUR = 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.';

export type Attribution = { planId: string | null; dateEffet: string };
export type Version = {
  id: string; planId: string; dateEffet: string; baremeStandard: Prisma.JsonValue; baremeReduit: Prisma.JsonValue;
  objectifCaMensuel: Prisma.Decimal; primeObjectifCa: Prisma.Decimal; objectifMargeMensuel: Prisma.Decimal; primeObjectifMarge: Prisma.Decimal; primeSuiviAdministratif: Prisma.Decimal;
  // Commissions sur contrats (I-4a, I-4b-1) : mode et valeur par type, case de la rétractation (C-5).
  recurrentAbonnementMode: string; recurrentAbonnementValeur: Prisma.Decimal | null; recurrentLocationMode: string; recurrentLocationValeur: Prisma.Decimal | null;
  retractationAnnuleCommission: boolean;
};
// Ce que le calcul lit d'une affaire : barème, base et CA ; le recalcul d'un complément y passe aussi des lignes figées.
export type AffaireCalculee = Pick<AffaireDuMois, 'baremeReduit' | 'base' | 'chiffreAffaires'>;
type Comptee<A extends AffaireCalculee = AffaireDuMois> = { affaire: A; version: Version };

const nombre = (d: Prisma.Decimal) => d.toNumber();
// Montant qui peut être masqué au commercial (base de nature marge, totaux qui en dépendent ; calculRoutes.ts).
const masquable = (d: Prisma.Decimal): number | null => d.toNumber();
const zero = () => new Prisma.Decimal(0);
// Précision du total exact du barème (constat R1 de l'audit des montants) : la somme des parts, chacune arrondie à 20 chiffres
// significatifs, peut tomber juste sous un demi-centime (723,755 € lu 723,75499… €, arrondi à 723,75 €).
const Exact = Prisma.Decimal.clone({ precision: 60 });

// Version appliquée un jour donné : attribution du commercial en vigueur ce jour (avec un plan), puis version de ce plan.
export function versionDuJour(attributions: readonly Attribution[], versionsParPlan: ReadonlyMap<string, Version[]>, jour: string): Version | null {
  const attribution = enVigueur(attributions, jour);
  if (!attribution?.planId) return null;
  return enVigueur(versionsParPlan.get(attribution.planId) ?? [], jour);
}

// Calcul exact d'un commercial sur ses affaires comptées (pur) : barème du total, parts, objectifs et primes.
export function calculerCompte<A extends AffaireCalculee>(comptees: readonly Comptee<A>[], versionObjectifs: Version | null, suiviMarque: boolean, faitGenerateur: FaitGenerateur) {
  const S = comptees.filter((c) => !c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
  const R = comptees.filter((c) => c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
  // Barème de chaque version appliqué au total du mois (Q-I-14), mémorisé par version.
  const baremes = new Map<string, { standard: Prisma.Decimal; reduit: Prisma.Decimal }>();
  for (const { version } of comptees) {
    if (baremes.has(version.id)) continue;
    baremes.set(version.id, { standard: commissionExacte(S, tranchesExactes(version.baremeStandard)), reduit: commissionExacte(R, tranchesExactes(version.baremeReduit)) });
  }
  // Poids de la répartition (R-1096-1) : somme des bases positives de chaque barème ; P ≥ S > 0 dès que S > 0.
  const positives = (liste: readonly Comptee<A>[], reduit: boolean) => liste.filter((c) => c.affaire.baremeReduit === reduit && c.affaire.base.gt(0)).reduce((s, c) => s.plus(c.affaire.base), zero());
  const Pstandard = positives(comptees, false), Preduit = positives(comptees, true);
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
    const siennes = comptees.filter((c) => c.version.id === v.id);
    const sv = siennes.filter((c) => !c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
    const rv = siennes.filter((c) => c.affaire.baremeReduit).reduce((s, c) => s.plus(c.affaire.base), zero());
    return {
      version: v, baseStandard: sv, baseReduite: rv, poidsStandard: positives(siennes, false), poidsReduit: positives(siennes, true),
      bareme: baremes.get(v.id)!, part: lignes.filter((l) => l.version.id === v.id).reduce((s, l) => s.plus(l.part), zero()),
    };
  });
  // Objectifs et primes : version du premier jour du mois (Q-I-20), sauf départ avant ce jour (M5).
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
    if (suiviMarque) primeSuivi = new Prisma.Decimal(versionObjectifs.primeSuiviAdministratif);
  }
  const totalExact = commission.plus(primeObjectifCa).plus(primeObjectifMarge).plus(primeSuivi);
  return {
    S, R, Pstandard, Preduit, lignes, commission, parVersion, chiffreAffaires,
    objectifs: { version: versionObjectifs, caAtteint, primeObjectifCa, margeAtteinte, primeObjectifMarge, suiviMarque, primeSuivi },
    totalExact, montantDu: auCentime(totalExact),
  };
}

export type CompteExact = ReturnType<typeof calculerCompte<AffaireDuMois>>;
export type SansMontant = { affaire: AffaireDuMois; motif: 'SANS_PLAN' | 'APRES_FIN_CONTRAT'; version: Version | null; difference: Prisma.Decimal | null };
export type CommercialExact = {
  compte: { id: string; name: string; actif: boolean; role: string };
  finContrat: string | null;
  exact: CompteExact;
  sansMontant: SansMontant[];
  tardives: AffaireTardive[];
  // Compléments des affaires tardives du premier mois ouvert (I-2b-2b), par mois d'origine.
  complements: ComplementExact[];
  totalComplements: Prisma.Decimal;
  // Régularisations du mois ouvert (I-2b-2a), annulées comprises.
  regularisations: RegularisationCommission[];
  totalRegularisations: Prisma.Decimal;
  // Contrats récurrents du mois (I-4b-1) : comptés, chacun au centime, et listés sans montant ; total des commissions comptées.
  contrats: ContratCompte[];
  contratsSansMontant: ContratSansMontant[];
  totalContrats: Prisma.Decimal;
  // Montant dû = montant calculé du mois au centime + commissions sur contrats + compléments + régularisations non annulées.
  montantDu: Prisma.Decimal;
};

// Calcul exact d'un mois non arrêté (ouvert ou à venir) : base de la lecture indicative et de l'arrêté (arreteRoutes.ts).
// `reglages` : ceux que l'arrêté a lus sous verrou (arreteRoutes.ts), pour figer les bornes qu'il a contrôlées ; lus ici sinon.
type ReglagesCommission = { commissionFaitGenerateur: string | null; commissionJourCoupure: number | null } | null;
// tardifsDejaListes (état à une date, I-4b-3, N-1136-2) : un contrat tardif sans montant déjà listé sur un relevé figé est aussi
// rendu, avec son motif recalculé ; le relevé et l'arrêté ne le demandent jamais (un tardif sans montant n'y est listé qu'une fois).
export async function calculerMoisExact(cle: string, arretes: readonly ArreteResume[], options: { commercialId?: string; reglages?: ReglagesCommission; tardifsDejaListes?: boolean } = {}) {
  const [reglages, societe, parametres] = await Promise.all([
    options.reglages !== undefined ? options.reglages
      : prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: { commissionFaitGenerateur: true, commissionJourCoupure: true } }),
    getCompanySettings(), getParametres(),
  ]);
  const faitGenerateur = (reglages?.commissionFaitGenerateur ?? null) as FaitGenerateur | null;
  const jourCoupure = reglages?.commissionJourCoupure ?? null;
  const fuseau = societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
  const { premierJour, dernierJour } = bornesMoisOuvert(cle, jourCoupure, arretes);
  const entete = { mois: cle, premierJour, dernierJour, reglages: { faitGenerateur, jourCoupure } };
  if (!faitGenerateur) return { ...entete, faitGenerateur, commerciaux: [] as CommercialExact[] };

  // Régularisations non figées : celles du mois ouvert seulement (cadrage d'I-2b, version 4, § 2.1).
  const regularisations = arretes.length && cle === moisOuvert(arretes) ? await regularisationsOuvertes(prisma, options.commercialId) : [];
  // Mois de référence des contrats sans signature (T21) : le mois de commission du jour, ou le premier mois ouvert s'il le dépasse
  // (même règle que « Mes commissions », calculRoutes.ts).
  const aujourdhui = aujourdHuiEntreprise(fuseau);
  const ouvert = moisOuvert(arretes);
  const civil = moisDuJour(aujourdhui, jourCoupure);
  const moisDeReference = ouvert && ouvert > civil ? ouvert : civil;
  // Contrats tardifs (I-4b-2a, règle 12) : lus pour le premier mois ouvert seulement, comme les affaires tardives.
  const finArretee = arretes.length && cle === moisOuvert(arretes) ? dernierJourArrete(arretes) : null;
  const [{ affaires, tardives, affairesTardives }, contratsLus, tardifsLus] = await Promise.all([
    affairesDuMois({
      cle, faitGenerateur, fuseau, parametres, commercialId: options.commercialId,
      moisDe: (jour) => moisDeLAffaire(jour, faitGenerateur, jourCoupure, arretes),
      origineTardive: arretes.length && cle === moisOuvert(arretes) ? origineDesTardives(arretes) : undefined,
    }),
    contratsDuMois({ premierJour, dernierJour }, { commercialId: options.commercialId, avecNonSignes: cle === moisDeReference }),
    finArretee ? contratsTardifs(finArretee, { commercialId: options.commercialId }) : Promise.resolve([]),
  ]);
  // Comptes calculés (M3) : tout commercial d'une affaire du mois ou titulaire d'une attribution, actif ou non.
  const attributionsBrutes = await prisma.attributionPlanCommercial.findMany({
    where: options.commercialId ? { commercialId: options.commercialId } : {}, select: { commercialId: true, planId: true, dateEffet: true },
  });
  const ids = [...new Set([
    ...affaires.map((a) => a.commercialId), ...tardives.map((a) => a.commercialId), ...attributionsBrutes.map((a) => a.commercialId), ...regularisations.map((r) => r.commercialId),
    ...contratsLus.signes.map((c) => c.commercialId), ...contratsLus.nonSignes.map((c) => c.commercialId), ...tardifsLus.map((t) => t.contrat.commercialId),
  ])];
  if (!ids.length) return { ...entete, faitGenerateur, commerciaux: [] as CommercialExact[] };
  const [comptes, versionsBrutes, suivis] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, actif: true, role: true, dateFinContrat: true }, orderBy: { name: 'asc' } }),
    prisma.versionPlanCommercial.findMany({ where: { planId: { in: [...new Set(attributionsBrutes.map((a) => a.planId).filter((p): p is string => !!p))] } } }),
    prisma.primeMensuelleCommercial.findMany({ where: { commercialId: { in: ids }, periode: cle, suiviAdministratif: true }, select: { commercialId: true } }),
  ]);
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
  const complements = await complementsDuMois({
    arretes, tardives: affairesTardives, versionsParPlan,
    comptes: comptes.map((c) => ({ id: c.id, finContrat: c.dateFinContrat ? jourDe(c.dateFinContrat) : null, attributions: attributionsParCompte.get(c.id) ?? [] })),
  });

  const commerciaux: CommercialExact[] = comptes.map((compte) => {
    const attributions = attributionsParCompte.get(compte.id) ?? [];
    const finContrat = compte.dateFinContrat ? jourDe(compte.dateFinContrat) : null;
    const comptees: Comptee[] = [];
    const sansMontant: SansMontant[] = [];
    for (const affaire of affaires.filter((a) => a.commercialId === compte.id)) {
      const version = versionDuJour(attributions, versionsParPlan, affaire.jourPlan) ?? versionDuJour(attributions, versionsParPlan, affaire.jourFaitGenerateur);
      if (finContrat && affaire.jourFaitGenerateur > finContrat) sansMontant.push({ affaire, motif: 'APRES_FIN_CONTRAT', version, difference: null });
      else if (!version) sansMontant.push({ affaire, motif: 'SANS_PLAN', version: null, difference: null });
      else comptees.push({ affaire, version });
    }
    const versionObjectifs = finContrat && premierJour > finContrat ? null : versionDuJour(attributions, versionsParPlan, premierJour);
    const exact = calculerCompte(comptees, versionObjectifs, marques.has(compte.id), faitGenerateur);
    for (const s of sansMontant) {
      if (s.motif === 'APRES_FIN_CONTRAT' && s.version) {
        s.difference = calculerCompte([...comptees, { affaire: s.affaire, version: s.version }], versionObjectifs, marques.has(compte.id), faitGenerateur).totalExact.minus(exact.totalExact);
      }
    }
    const siennes = regularisations.filter((r) => r.commercialId === compte.id);
    const total = totalRegularisations(siennes);
    const sesComplements = complements.get(compte.id) ?? [];
    const totalComplements = sesComplements.reduce((s, k) => s.plus(k.montant), new Prisma.Decimal(0));
    // Contrats (I-4b-1) : version au jour de signature ; un contrat sans signature, listé au mois de référence si la version du jour
    // en commissionne le type (motif levable, T21).
    const contrats: ContratCompte[] = [];
    const contratsSansMontant: ContratSansMontant[] = [];
    for (const contrat of contratsLus.signes.filter((c) => c.commercialId === compte.id)) {
      const sort = commissionDuContrat(contrat, versionDuJour(attributions, versionsParPlan, contrat.jourSignature!), finContrat);
      if (sort && estCompte(sort)) contrats.push(sort);
      else if (sort) contratsSansMontant.push(sort);
    }
    for (const contrat of contratsLus.nonSignes.filter((c) => c.commercialId === compte.id)) {
      const version = versionDuJour(attributions, versionsParPlan, aujourdhui);
      if (version && reglageDuType(version, contrat.type) && !exclusParRetractation(contrat, version)) contratsSansMontant.push({ contrat, version, motif: 'SIGNATURE_A_SAISIR' });
    }
    // Contrats tardifs (I-4b-2a, règle 12) : comptés entiers ici, avec leur mois d'origine ; sans montant, listés seulement s'ils
    // n'ont encore figuré sur aucun relevé figé (ils restent comptés dès que leur motif est levé).
    for (const { contrat, dejaListe } of tardifsLus.filter((t) => t.contrat.commercialId === compte.id)) {
      const sort = commissionDuContrat(contrat, versionDuJour(attributions, versionsParPlan, contrat.jourSignature!), finContrat);
      const moisOrigine = moisOrigineTardive(contrat.jourSignature!, arretes).mois;
      if (sort && estCompte(sort)) contrats.push({ ...sort, moisOrigine });
      else if (sort && (!dejaListe || options.tardifsDejaListes)) contratsSansMontant.push({ ...sort, moisOrigine });
    }
    const totalContrats = contrats.reduce((s, c) => s.plus(c.commission), new Prisma.Decimal(0));
    return {
      compte, finContrat, exact, sansMontant, tardives: tardives.filter((t) => t.commercialId === compte.id),
      complements: sesComplements, totalComplements, regularisations: siennes, totalRegularisations: total,
      contrats, contratsSansMontant, totalContrats,
      montantDu: exact.montantDu.plus(totalContrats).plus(totalComplements).plus(total),
    };
  });
  return { ...entete, faitGenerateur, commerciaux };
}

const versionLue = (v: Version, nomPlan: ReadonlyMap<string, string>) => ({ id: v.id, dateEffet: v.dateEffet, plan: { id: v.planId, nom: nomPlan.get(v.planId) ?? '' } });
// Contrat d'une ligne du relevé (I-4b-1) : le commercial lit le client, le libellé, la signature et le détail de la base de ses
// contrats, sans accès au registre des contrats (règle 15 du cadrage d'I-4, version 2).
const contratLisible = (c: ContratCompte['contrat']) => ({
  contratId: c.id, libelle: c.libelle, type: c.type, client: c.client, jourSignature: c.jourSignature, jourDebut: c.jourDebut,
});

// Alerte d'un contrat compté au mois ouvert qui ne désigne aucun contrat remplacé (I-4b-2b ; R-I4-4 de l'avis de l'expert-comptable
// sur le cadrage d'I-4, choix par défaut, à confirmer) : un contrat annulé du même client et du même commercial, déjà compté à un
// arrêté et remplacé par aucun contrat, est peut-être le même : l'écran invite à le désigner avant l'arrêté. Simple alerte : deux
// contrats distincts du même client restent possibles, et l'arrêté n'est pas refusé.
export async function alertesRemplacement(contrats: readonly ContratCompte[]): Promise<Map<string, { libelle: string; mois: string }>> {
  const sans = contrats.filter((c) => !c.contrat.remplace);
  const alertes = new Map<string, { libelle: string; mois: string }>();
  if (!sans.length) return alertes;
  const candidats = await prisma.ligneContratCommission.findMany({
    where: { contratCompteId: { not: null }, clientId: { in: [...new Set(sans.map((c) => c.contrat.client.id))] }, contratRecurrent: { statut: 'ANNULE', remplacePar: { is: null } } },
    select: { clientId: true, libelle: true, releve: { select: { commercialId: true, arrete: { select: { mois: true } } } } },
    orderBy: [{ jourSignature: 'desc' }, { id: 'asc' }],
  });
  for (const c of sans) {
    const trouve = candidats.find((k) => k.clientId === c.contrat.client.id && k.releve.commercialId === c.contrat.commercialId);
    if (trouve) alertes.set(c.contrat.id, { libelle: trouve.libelle, mois: trouve.releve.arrete.mois });
  }
  return alertes;
}

// Lecture indicative d'un mois (route GET /api/commissions) ; un mois arrêté se lit par lireReleveArrete (releve.ts).
export async function calculerCommissions(cle: string, arretes: readonly ArreteResume[], options: { commercialId?: string } = {}) {
  if (statutMois(cle, arretes) === 'REPUTE_ARRETE') {
    return { mois: cle, statut: 'REPUTE_ARRETE' as const, indicatif: false, mention: MENTION_REPUTE_ARRETE, avertissements: [] as string[], commerciaux: [] };
  }
  const mois = await calculerMoisExact(cle, arretes, options);
  const entete = {
    mois: cle, premierJour: mois.premierJour, dernierJour: mois.dernierJour, reglages: mois.reglages, statut: 'OUVERT' as const, indicatif: true, mention: MENTION_INDICATIVE,
    transition: moisDeTransition(cle, mois, mois.reglages.jourCoupure),
    // Note du relevé dès qu'une régularisation négative y figure (R-1104-3 (a) de l'avis sur #1104 ; texte de R-I2b-1).
    noteRegularisationNegative: AIDE_REGULARISATION_NEGATIVE,
  };
  if (!mois.faitGenerateur) return { ...entete, avertissements: [AVERTISSEMENT_SANS_FAIT_GENERATEUR], commerciaux: [] };
  const plans = await prisma.planCommercial.findMany({ select: { id: true, nom: true } });
  const nomPlan = new Map(plans.map((p) => [p.id, p.nom]));
  const alertes = await alertesRemplacement(mois.commerciaux.flatMap((c) => c.contrats));
  const commerciaux = mois.commerciaux.map(({ compte, finContrat, exact, sansMontant, tardives, complements, totalComplements, regularisations, totalRegularisations: totalRegul, contrats, contratsSansMontant, totalContrats, montantDu }) => {
    const ligneAffaire = (a: AffaireDuMois) => ({
      chantierId: a.chantierId, chantier: a.chantier, devis: a.devis, faitGenerateur: a.faitGenerateur, jourFaitGenerateur: a.jourFaitGenerateur,
      jourPlan: a.jourPlan, nature: a.nature, base: masquable(a.base), avoirsPartielsHt: nombre(a.avoirsPartielsHt), chiffreAffaires: nombre(a.chiffreAffaires),
      bareme: a.baremeReduit ? 'REDUIT' as const : 'STANDARD' as const, detailBase: a.detail as typeof a.detail | null,
    });
    // Montant par différence exact et montant affiché (R-1102-4 b), sur le total sans l'affaire : celui du mois, ou le recalcul du
    // mois d'origine pour une affaire d'un complément, net de ce qui est déjà versé pour ce mois (R-1110-1).
    const ligneSansMontant = (s: { affaire: AffaireDuMois; motif: SansMontant['motif']; difference: Prisma.Decimal | null }, totalSans: Prisma.Decimal, dejaVerse?: Prisma.Decimal) => ({
      ...ligneAffaire(s.affaire), motif: s.motif, montantParDifference: s.difference ? nombre(s.difference) : null,
      montantParDifferenceAffiche: s.difference ? nombre(montantParDifferenceAffiche(totalSans, s.difference, dejaVerse)) : null,
    });
    const o = exact.objectifs;
    return {
      commercial: { id: compte.id, name: compte.name, actif: compte.actif },
      superAdmin: compte.role === 'SUPERADMIN',
      dateFinContrat: finContrat,
      lignes: exact.lignes.map((l) => ({ ...ligneAffaire(l.affaire), version: versionLue(l.version, nomPlan), montantIndicatif: nombre(l.part) })),
      sansMontant: sansMontant.map((s) => ligneSansMontant(s, exact.totalExact)),
      tardives,
      totaux: { baseStandard: masquable(exact.S), baseReduite: masquable(exact.R), chiffreAffaires: nombre(exact.chiffreAffaires), poidsStandard: masquable(exact.Pstandard), poidsReduit: masquable(exact.Preduit) },
      versions: exact.parVersion.map((v) => ({
        version: versionLue(v.version, nomPlan), baseStandard: masquable(v.baseStandard), baseReduite: masquable(v.baseReduite),
        poidsStandard: masquable(v.poidsStandard), poidsReduit: masquable(v.poidsReduit),
        baremeStandardDuTotal: nombre(v.bareme.standard), baremeReduitDuTotal: nombre(v.bareme.reduit), part: nombre(v.part),
      })),
      objectifs: {
        version: o.version ? versionLue(o.version, nomPlan) : null,
        objectifCaMensuel: o.version ? nombre(new Prisma.Decimal(o.version.objectifCaMensuel)) : null, caAtteint: o.caAtteint, primeObjectifCa: nombre(o.primeObjectifCa),
        objectifMargeMensuel: o.version ? nombre(new Prisma.Decimal(o.version.objectifMargeMensuel)) : null, margeAtteinte: o.margeAtteinte, primeObjectifMarge: nombre(o.primeObjectifMarge),
        suiviAdministratif: o.suiviMarque, primeSuiviAdministratif: nombre(o.primeSuivi),
      },
      commission: nombre(exact.commission),
      montantCalcule: nombre(exact.montantDu),
      complements: complements.map((k) => ({
        // Montant du mois d'origine recalculé, au centime, lu tel quel par l'écran (texte de R-1106-2 (a) ; R-1102-4 c).
        moisOrigine: k.moisOrigine, statutOrigine: k.statutOrigine, recalculExact: nombre(k.recalculExact), montantRecalcule: nombre(auCentime(k.recalculExact)),
        montantArreteOrigine: nombre(k.montantArreteOrigine), complementsAnterieurs: nombre(k.complementsAnterieurs), montant: nombre(k.montant),
        lignes: k.lignes.map((l) => ({ ...ligneAffaire(l.affaire), version: versionLue(l.version, nomPlan), montantIndicatif: nombre(l.part) })),
        sansMontant: k.sansMontant.map((s) => ligneSansMontant(s, k.recalculExact, k.montantArreteOrigine.plus(k.complementsAnterieurs))),
      })),
      totalComplements: nombre(totalComplements),
      regularisations: regularisations.map(regularisationLue),
      totalRegularisations: nombre(totalRegul),
      contrats: contrats.map((c) => ({
        ...contratLisible(c.contrat), version: versionLue(c.version, nomPlan), mode: c.mode, valeur: nombre(c.valeur), detail: c.detail, commission: nombre(c.commission),
        moisOrigine: c.moisOrigine ?? null,
        // Alerte du contrat peut-être recréé (I-4b-2b), seulement quand elle existe : la ligne garde la forme de la ligne figée.
        ...(alertes.has(c.contrat.id) ? { alerteRemplacement: alertes.get(c.contrat.id) } : {}),
      })),
      contratsSansMontant: contratsSansMontant.map((c) => ({
        ...contratLisible(c.contrat), version: c.version ? versionLue(c.version, nomPlan) : null, motif: c.motif, levable: MOTIFS_LEVABLES.includes(c.motif),
        moisOrigine: c.moisOrigine ?? null,
      })),
      totalContrats: nombre(totalContrats),
      montantDu: nombre(montantDu),
    };
  });
  return { ...entete, avertissements: [] as string[], commerciaux };
}
