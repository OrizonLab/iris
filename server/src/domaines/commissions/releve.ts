import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { dateSeuleEnJourCivil } from '../../commun/dates';
import type { DetailBase } from './affaires';
import { type ArreteResume, INTITULE_RELEVE, moisDeTransition, resumeArrete } from './arretes';
import type { CommercialExact, Version, calculerMoisExact } from './calcul';
import { AIDE_REGULARISATION_NEGATIVE, regularisationLue } from './regularisations';
import { auCentime, montantParDifferenceAffiche } from './bareme';
import { type ContratCompte, type ContratSansMontant, MOTIFS_LEVABLES, type MotifContratSansMontant } from './contrats';

// ---------------------------------------------------------------------------
// Relevé figé d'un mois arrêté (lot (i), sous-lot I-2b-1 ; cadrage d'I-2b, version 3, § 2.5 et 2.7, #1080, commentaire
// 8145394636 ; réserve 3 du lot, R-I2-5, R-I2b-4, R-1100-1, R-1100-2 a). Écriture à l'arrêté (figerMois) et lecture
// (lireReleveArrete), dans la forme de la lecture indicative (calcul.ts), plus l'arrêté, les poids, le détail de la base et
// l'intitulé de la règle 9 ; montants bruts, sans la mention des montants indicatifs. Le masquage de la marge pour le
// commercial (calculRoutes.ts) s'y applique de même. Depuis I-2b-2b : compléments des affaires tardives figés sur le relevé qui
// les paie, avec leurs affaires (lignes de source COMPLEMENT et leur mois d'origine) et leur recalcul (complements.ts). Depuis
// I-4b-2a : contrats comptés (figés une fois pour toutes) et listés sans montant, du mois ou tardifs, et leur total.
// ---------------------------------------------------------------------------

type Client = Prisma.TransactionClient | typeof prisma;
const texte = (d: Prisma.Decimal) => d.toString();
const decimal = (d: Prisma.Decimal) => new Prisma.Decimal(d.toString());
const nombre = (v: Prisma.Decimal | string | number) => Number(v.toString());
const colonneDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`);

export async function lireArretes(client: Client = prisma): Promise<ArreteResume[]> {
  const arretes = await client.arreteCommission.findMany({ orderBy: { mois: 'asc' }, select: { mois: true, premierJour: true, dernierJour: true, faitGenerateur: true, jourCoupure: true } });
  return arretes.map(resumeArrete);
}

const versionFigee = (v: Version, nomPlan: ReadonlyMap<string, string>) => ({ id: v.id, dateEffet: v.dateEffet, plan: { id: v.planId, nom: nomPlan.get(v.planId) ?? '' } });

// Marquage de la prime de suivi : dernière entrée du journal pour ce commercial et cette période (auteur et instant), ou null.
async function marquagesDuMois(client: Client, cle: string, ids: string[]) {
  const entrees = ids.length ? await client.journalAdministration.findMany({
    where: { type: 'PRIME_COMMERCIAL', cibleId: { in: ids }, detail: `Période ${cle.slice(5, 7)}-${cle.slice(0, 4)}` },
    orderBy: { createdAt: 'desc' }, select: { cibleId: true, auteurNom: true, createdAt: true },
  }) : [];
  const parCompte = new Map<string, { auteur: string; le: string }>();
  for (const e of entrees) if (e.cibleId && !parCompte.has(e.cibleId)) parCompte.set(e.cibleId, { auteur: e.auteurNom, le: e.createdAt.toISOString() });
  return parCompte;
}

// Fige le calcul exact d'un mois (arreteRoutes.ts, sous le verrou des arrêtés) : arrêté, relevés, lignes comptées et sans montant.
export async function figerMois(
  tx: Prisma.TransactionClient,
  mois: Awaited<ReturnType<typeof calculerMoisExact>>,
  arrete: { methode: string; auteurId: string; auteurNom: string },
) {
  const plans = await tx.planCommercial.findMany({ select: { id: true, nom: true } });
  const nomPlan = new Map(plans.map((p) => [p.id, p.nom]));
  const marquages = await marquagesDuMois(tx, mois.mois, mois.commerciaux.filter((c) => c.exact.objectifs.suiviMarque).map((c) => c.compte.id));
  const cree = await tx.arreteCommission.create({
    data: {
      mois: mois.mois, premierJour: colonneDate(mois.premierJour), dernierJour: colonneDate(mois.dernierJour),
      faitGenerateur: mois.faitGenerateur!, jourCoupure: mois.reglages.jourCoupure, methode: arrete.methode, auteurId: arrete.auteurId, auteurNom: arrete.auteurNom,
    },
  });
  for (const c of mois.commerciaux as CommercialExact[]) {
    const { exact } = c;
    const o = exact.objectifs;
    const releve = await tx.releveCommission.create({
      data: {
        arreteId: cree.id, commercialId: c.compte.id, commercialNom: c.compte.name, superAdmin: c.compte.role === 'SUPERADMIN',
        dateFinContrat: c.finContrat ? colonneDate(c.finContrat) : null,
        baseStandard: decimal(exact.S), baseReduite: decimal(exact.R), poidsStandard: decimal(exact.Pstandard), poidsReduit: decimal(exact.Preduit),
        chiffreAffaires: decimal(exact.chiffreAffaires),
        versions: exact.parVersion.map((v) => ({
          version: versionFigee(v.version, nomPlan), baremeStandard: v.version.baremeStandard, baremeReduit: v.version.baremeReduit,
          baseStandard: texte(v.baseStandard), baseReduite: texte(v.baseReduite), poidsStandard: texte(v.poidsStandard), poidsReduit: texte(v.poidsReduit),
          baremeStandardDuTotal: texte(v.bareme.standard), baremeReduitDuTotal: texte(v.bareme.reduit), part: texte(v.part),
        })) as Prisma.InputJsonValue,
        objectifs: {
          version: o.version ? versionFigee(o.version, nomPlan) : null,
          objectifCaMensuel: o.version ? texte(new Prisma.Decimal(o.version.objectifCaMensuel)) : null, caAtteint: o.caAtteint, primeObjectifCa: texte(o.primeObjectifCa),
          objectifMargeMensuel: o.version ? texte(new Prisma.Decimal(o.version.objectifMargeMensuel)) : null, margeAtteinte: o.margeAtteinte, primeObjectifMarge: texte(o.primeObjectifMarge),
          suiviAdministratif: o.suiviMarque, primeSuiviAdministratif: texte(o.primeSuivi), marquageSuivi: marquages.get(c.compte.id) ?? null,
        } as Prisma.InputJsonValue,
        commissionExacte: decimal(exact.commission), totalExact: decimal(exact.totalExact), montantDu: decimal(c.montantDu),
        totalRegularisations: decimal(c.totalRegularisations), totalComplements: decimal(c.totalComplements), totalContrats: decimal(c.totalContrats),
      },
    });
    // Contrats (I-4b-2a, règles 11 et 12) : une ligne comptée fige le contrat (contratCompteId, unique) ; une ligne sans montant
    // garde ce que le relevé montrait.
    const ligneContrat = (k: ContratCompte | ContratSansMontant) => ({
      releveId: releve.id, contratRecurrentId: k.contrat.id, libelle: k.contrat.libelle, type: k.contrat.type, clientId: k.contrat.client.id, clientNom: k.contrat.client.nom,
      jourSignature: k.contrat.jourSignature ? colonneDate(k.contrat.jourSignature) : null, jourDebut: colonneDate(k.contrat.jourDebut),
      versionId: k.version?.id ?? null, planNom: k.version ? (nomPlan.get(k.version.planId) ?? '') : null,
      source: k.moisOrigine ? 'TARDIF' : 'MOIS', moisOrigine: k.moisOrigine ?? null,
    });
    for (const k of c.contrats) {
      await tx.ligneContratCommission.create({
        data: { ...ligneContrat(k), contratCompteId: k.contrat.id, mode: k.mode, valeur: decimal(k.valeur), detailBase: k.detail as unknown as Prisma.InputJsonValue, commission: decimal(k.commission) },
      });
    }
    for (const k of c.contratsSansMontant) await tx.ligneContratCommission.create({ data: { ...ligneContrat(k), motifSansMontant: k.motif } });
    // Régularisations du mois ouvert (I-2b-2a), annulées comprises : figées sur ce relevé, telles quelles (déclencheur).
    if (c.regularisations.length) {
      const { count } = await tx.regularisationCommission.updateMany({ where: { id: { in: c.regularisations.map((r) => r.id) }, releveId: null }, data: { releveId: releve.id } });
      if (count !== c.regularisations.length) throw new Error('Régularisations modifiées pendant l\'arrêté.');
    }
    const commun = (a: CommercialExact['exact']['lignes'][number]['affaire']) => ({
      releveId: releve.id, chantierId: a.chantierId, chantierNom: a.chantier, devis: a.devis ?? Prisma.JsonNull, jourPlan: colonneDate(a.jourPlan),
      faitGenerateur: a.faitGenerateur, jourFaitGenerateur: colonneDate(a.jourFaitGenerateur), bareme: a.baremeReduit ? 'REDUIT' : 'STANDARD', nature: a.nature,
      base: decimal(a.base), chiffreAffaires: decimal(a.chiffreAffaires), detailBase: a.detail as Prisma.InputJsonValue,
    });
    for (const l of exact.lignes) {
      await tx.ligneArreteCommission.create({ data: { ...commun(l.affaire), versionId: l.version.id, planNom: nomPlan.get(l.version.planId) ?? '', part: decimal(l.part) } });
    }
    for (const s of c.sansMontant) {
      await tx.ligneArreteCommission.create({
        data: {
          ...commun(s.affaire), versionId: s.version?.id ?? null, planNom: s.version ? (nomPlan.get(s.version.planId) ?? '') : null,
          motifSansMontant: s.motif, montantParDifference: s.difference ? decimal(s.difference) : null,
        },
      });
    }
    // Compléments (I-2b-2b) : le complément de chaque mois d'origine, puis ses affaires tardives, figées avec leur mois d'origine
    // (elles ne comptent plus ailleurs, règle 2), y compris celles sans montant.
    for (const k of c.complements) {
      await tx.complementCommission.create({
        data: {
          releveId: releve.id, moisOrigine: k.moisOrigine, statutOrigine: k.statutOrigine, recalculExact: decimal(k.recalculExact),
          montantArreteOrigine: decimal(k.montantArreteOrigine), complementsAnterieurs: decimal(k.complementsAnterieurs), montant: decimal(k.montant),
        },
      });
      const origine = { source: 'COMPLEMENT', moisOrigine: k.moisOrigine };
      for (const l of k.lignes) {
        await tx.ligneArreteCommission.create({ data: { ...commun(l.affaire), ...origine, versionId: l.version.id, planNom: nomPlan.get(l.version.planId) ?? '', part: decimal(l.part) } });
      }
      for (const s of k.sansMontant) {
        await tx.ligneArreteCommission.create({
          data: {
            ...commun(s.affaire), ...origine, versionId: s.version?.id ?? null, planNom: s.version ? (nomPlan.get(s.version.planId) ?? '') : null,
            motifSansMontant: s.motif, montantParDifference: s.difference ? decimal(s.difference) : null,
          },
        });
      }
    }
  }
  return cree;
}

type LigneFigee = Prisma.LigneArreteCommissionGetPayload<{ include: { version: { select: { id: true; dateEffet: true; planId: true } } } }>;
type ContratFige = Prisma.LigneContratCommissionGetPayload<{ include: { version: { select: { id: true; dateEffet: true; planId: true } } } }>;

// Ligne de contrat figée, dans la forme de la lecture indicative (calcul.ts) ; moisOrigine pour un contrat tardif.
function contratFigeLisible(l: ContratFige) {
  const commun = {
    contratId: l.contratRecurrentId, libelle: l.libelle, type: l.type as 'ABONNEMENT' | 'LOCATION', client: { id: l.clientId, nom: l.clientNom },
    jourSignature: l.jourSignature ? dateSeuleEnJourCivil(l.jourSignature) : null, jourDebut: dateSeuleEnJourCivil(l.jourDebut),
    version: l.version ? { id: l.version.id, dateEffet: dateSeuleEnJourCivil(l.version.dateEffet), plan: { id: l.version.planId, nom: l.planNom ?? '' } } : null,
    moisOrigine: l.moisOrigine,
  };
  return l.commission === null
    ? { compte: false as const, ligne: { ...commun, motif: l.motifSansMontant as MotifContratSansMontant, levable: MOTIFS_LEVABLES.includes(l.motifSansMontant as MotifContratSansMontant) } }
    : { compte: true as const, ligne: { ...commun, mode: l.mode as 'DEVELOPPE' | 'PRISE_COMMANDE', valeur: nombre(l.valeur!), detail: l.detailBase, commission: nombre(l.commission) } };
}

// Lecture d'un mois arrêté (route GET /api/commissions, /mes-commissions), dans la forme de la lecture indicative.
export async function lireReleveArrete(cle: string, options: { commercialId?: string } = {}) {
  const arrete = await prisma.arreteCommission.findUnique({ where: { mois: cle } });
  if (!arrete) return null;
  const releves = await prisma.releveCommission.findMany({
    where: { arreteId: arrete.id, ...(options.commercialId ? { commercialId: options.commercialId } : {}) },
    include: {
      commercial: { select: { actif: true } },
      lignes: { include: { version: { select: { id: true, dateEffet: true, planId: true } } }, orderBy: [{ jourFaitGenerateur: 'asc' }, { chantierNom: 'asc' }] },
      regularisations: { orderBy: [{ creeLe: 'asc' }, { id: 'asc' }] },
      complements: { orderBy: { moisOrigine: 'asc' } },
      contrats: { include: { version: { select: { id: true, dateEffet: true, planId: true } } }, orderBy: [{ jourSignature: 'asc' }, { libelle: 'asc' }, { id: 'asc' }] },
    },
    orderBy: { commercialNom: 'asc' },
  });
  const ligneAffaire = (l: LigneFigee) => {
    const detail = l.detailBase as unknown as DetailBase;
    const avoirs = detail.avoirs.reduce((s, a) => s.plus(String(a.totalHt)), new Prisma.Decimal(0));
    return {
      chantierId: l.chantierId, chantier: l.chantierNom, devis: l.devis as { id: string; numero: string; version: number } | null,
      faitGenerateur: l.faitGenerateur, jourFaitGenerateur: dateSeuleEnJourCivil(l.jourFaitGenerateur), jourPlan: dateSeuleEnJourCivil(l.jourPlan),
      nature: l.nature as 'CA' | 'MARGE', base: nombre(l.base) as number | null, avoirsPartielsHt: avoirs.toNumber(), chiffreAffaires: nombre(l.chiffreAffaires),
      bareme: l.bareme as 'STANDARD' | 'REDUIT', detailBase: detail as DetailBase | null,
    };
  };
  const versionLue = (l: LigneFigee) => (l.version ? { id: l.version.id, dateEffet: dateSeuleEnJourCivil(l.version.dateEffet), plan: { id: l.version.planId, nom: l.planNom ?? '' } } : null);
  type VersionJson = { version: unknown; baseStandard: string; baseReduite: string; poidsStandard: string; poidsReduit: string; baremeStandardDuTotal: string; baremeReduitDuTotal: string; part: string; baremeStandard: unknown; baremeReduit: unknown };
  type ObjectifsJson = Record<string, unknown> & { objectifCaMensuel: string | null; primeObjectifCa: string; objectifMargeMensuel: string | null; primeObjectifMarge: string; primeSuiviAdministratif: string };
  const comptee = (l: LigneFigee) => ({ ...ligneAffaire(l), version: versionLue(l)!, montantIndicatif: nombre(l.part!) });
  // Montant par différence affiché (R-1102-4 b), calculé à la lecture sur le total exact figé sans l'affaire : celui du relevé, ou
  // le recalcul figé du mois d'origine pour une affaire d'un complément, net de ce qui était déjà versé pour ce mois (R-1110-1) ;
  // le relevé n'est pas réécrit.
  const sansMontant = (l: LigneFigee, totalSans: Prisma.Decimal, dejaVerse?: Prisma.Decimal) => ({
    ...ligneAffaire(l), motif: l.motifSansMontant as 'SANS_PLAN' | 'APRES_FIN_CONTRAT', montantParDifference: l.montantParDifference === null ? null : nombre(l.montantParDifference),
    montantParDifferenceAffiche: l.montantParDifference === null ? null
      : montantParDifferenceAffiche(totalSans, new Prisma.Decimal(l.montantParDifference.toString()), dejaVerse).toNumber(),
  });
  const commerciaux = releves.map((r) => {
    const o = r.objectifs as ObjectifsJson;
    const duMois = r.lignes.filter((l) => l.source === 'MOIS');
    const contrats = r.contrats.map(contratFigeLisible);
    return {
      commercial: { id: r.commercialId, name: r.commercialNom, actif: r.commercial.actif },
      superAdmin: r.superAdmin,
      dateFinContrat: r.dateFinContrat ? dateSeuleEnJourCivil(r.dateFinContrat) : null,
      lignes: duMois.filter((l) => l.part !== null).map(comptee),
      sansMontant: duMois.filter((l) => l.part === null).map((l) => sansMontant(l, new Prisma.Decimal(r.totalExact.toString()))),
      tardives: [],
      totaux: {
        baseStandard: nombre(r.baseStandard) as number | null, baseReduite: nombre(r.baseReduite) as number | null, chiffreAffaires: nombre(r.chiffreAffaires),
        poidsStandard: nombre(r.poidsStandard) as number | null, poidsReduit: nombre(r.poidsReduit) as number | null,
      },
      versions: (r.versions as VersionJson[]).map((v) => ({
        version: v.version, baremeStandard: v.baremeStandard, baremeReduit: v.baremeReduit,
        baseStandard: nombre(v.baseStandard) as number | null, baseReduite: nombre(v.baseReduite) as number | null,
        poidsStandard: nombre(v.poidsStandard) as number | null, poidsReduit: nombre(v.poidsReduit) as number | null,
        baremeStandardDuTotal: nombre(v.baremeStandardDuTotal), baremeReduitDuTotal: nombre(v.baremeReduitDuTotal), part: nombre(v.part),
      })),
      objectifs: {
        ...o,
        objectifCaMensuel: o.objectifCaMensuel === null ? null : nombre(o.objectifCaMensuel), primeObjectifCa: nombre(o.primeObjectifCa),
        objectifMargeMensuel: o.objectifMargeMensuel === null ? null : nombre(o.objectifMargeMensuel), primeObjectifMarge: nombre(o.primeObjectifMarge),
        primeSuiviAdministratif: nombre(o.primeSuiviAdministratif),
      },
      commission: nombre(r.commissionExacte),
      montantCalcule: nombre(r.montantDu.minus(r.totalRegularisations).minus(r.totalComplements).minus(r.totalContrats)),
      complements: r.complements.map((k) => {
        const siennes = r.lignes.filter((l) => l.source === 'COMPLEMENT' && l.moisOrigine === k.moisOrigine);
        return {
          moisOrigine: k.moisOrigine, statutOrigine: k.statutOrigine as 'ARRETE' | 'REPUTE_ARRETE', recalculExact: nombre(k.recalculExact),
          montantRecalcule: nombre(auCentime(new Prisma.Decimal(k.recalculExact.toString()))),
          montantArreteOrigine: nombre(k.montantArreteOrigine), complementsAnterieurs: nombre(k.complementsAnterieurs), montant: nombre(k.montant),
          lignes: siennes.filter((l) => l.part !== null).map(comptee),
          sansMontant: siennes.filter((l) => l.part === null).map((l) => sansMontant(
            l, new Prisma.Decimal(k.recalculExact.toString()), new Prisma.Decimal(k.montantArreteOrigine.toString()).plus(k.complementsAnterieurs.toString()),
          )),
        };
      }),
      totalComplements: nombre(r.totalComplements),
      regularisations: r.regularisations.map(regularisationLue),
      totalRegularisations: nombre(r.totalRegularisations),
      // Commissions sur contrats (I-4b-2a) : lignes figées à l'arrêté, du mois et tardives.
      contrats: contrats.flatMap((k) => (k.compte ? [k.ligne] : [])), contratsSansMontant: contrats.flatMap((k) => (k.compte ? [] : [k.ligne])),
      totalContrats: nombre(r.totalContrats),
      montantDu: nombre(r.montantDu),
    };
  });
  return {
    mois: cle, premierJour: dateSeuleEnJourCivil(arrete.premierJour), dernierJour: dateSeuleEnJourCivil(arrete.dernierJour),
    reglages: { faitGenerateur: arrete.faitGenerateur, jourCoupure: arrete.jourCoupure },
    statut: 'ARRETE' as const, indicatif: false, intitule: INTITULE_RELEVE,
    transition: moisDeTransition(cle, { premierJour: dateSeuleEnJourCivil(arrete.premierJour), dernierJour: dateSeuleEnJourCivil(arrete.dernierJour) }, arrete.jourCoupure),
    noteRegularisationNegative: AIDE_REGULARISATION_NEGATIVE,
    arrete: { id: arrete.id, methode: arrete.methode, auteur: arrete.auteurNom, creeLe: arrete.creeLe.toISOString() },
    avertissements: [] as string[], commerciaux,
  };
}

// Liste des arrêtés (route GET /api/commissions/arretes) : mois, bornes, réglages, auteur, instant, montant dû total.
export async function listerArretes() {
  const arretes = await prisma.arreteCommission.findMany({ orderBy: { mois: 'desc' }, include: { releves: { select: { montantDu: true } } } });
  return arretes.map((a) => ({
    id: a.id, mois: a.mois, premierJour: dateSeuleEnJourCivil(a.premierJour), dernierJour: dateSeuleEnJourCivil(a.dernierJour),
    faitGenerateur: a.faitGenerateur, jourCoupure: a.jourCoupure, methode: a.methode, auteur: a.auteurNom, creeLe: a.creeLe.toISOString(),
    commerciaux: a.releves.length, montantDu: a.releves.reduce((s, r) => s.plus(r.montantDu), new Prisma.Decimal(0)).toNumber(),
  }));
}
