import type { Express, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { dateSeuleEnJourCivil } from '../../commun/dates';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin, requireSuperAdmin } from '../../http/gardes';
import { changementsJournal, journaliserAdministration, verrouillerReglage } from '../../commun/journal-administration';
import { COMMERCIAL_OR_FILTER, isCommercialLike, isSuperAdminRole } from '../../droits/roles';
import { SaisieRemunerationInvalide, upsertSingleton } from '../parametres/metier';
import {
  REFUS_ATTRIBUTION_AVANT_VERSION, REFUS_ATTRIBUTION_INCHANGEE, REFUS_ATTRIBUTION_MEME_JOUR, REFUS_ATTRIBUTION_PASSEE, REFUS_ATTRIBUTION_SOI,
  REFUS_ATTRIBUTION_SOI_ANNULATION, REFUS_ATTRIBUTION_SUPPRESSION, REFUS_COMMERCIAL_INTROUVABLE, REFUS_NOM_PLAN_PRIS, REFUS_PAS_COMMERCIAL, REFUS_PLAN_ATTRIBUE, REFUS_PLAN_DESACTIVE,
  REFUS_PLAN_INTROUVABLE, REFUS_PREMIERE_VERSION, REFUS_REGLAGES_INCOMPLETS, REFUS_VERSION_MEME_JOUR, REFUS_VERSION_PASSEE, REFUS_VERSION_SOI, REFUS_VERSION_SUPPRESSION, RefusPlanCommercial,
  enVigueur, jourDe, jourSociete, lireContenuVersion, lireDateEffet, lireFaitGenerateur, lireJourCoupure, lireNomPlan, versionLisible,
} from './metier';

// ---------------------------------------------------------------------------
// Routes des plans commerciaux (lot (i), sous-lot I-1a ; règles dans ./metier.ts). Lecture des plans, attributions et réglages :
// administration (super administrateur, administrateur, directeur ; droit cible remuneration.consulter). Écritures : super
// administrateur seul (remuneration.modifier, comme les règles de rémunération actuelles), journalisées au journal des paramètres
// et des droits (type REMUNERATION), sous le verrou des réglages de rémunération, qui les met à la file. Le commercial lit son
// plan en vigueur (règle 10 du cadrage #1080, validée le 27-12-2026 : écart déclaré à la matrice cible, les objectifs devant
// être connus en début de période) et ses changements à venir (choix par défaut, à confirmer). Aucune clé d'intégration, aucune
// route /api/v1.
// ---------------------------------------------------------------------------
const lecture = [requireAuth, requireAdmin];
const ecriture = [requireAuth, requireSuperAdmin];

const SELECT_VERSION = {
  id: true, planId: true, dateEffet: true, baremeStandard: true, baremeReduit: true, objectifCaMensuel: true, primeObjectifCa: true,
  objectifMargeMensuel: true, primeObjectifMarge: true, primeSuiviAdministratif: true, createdAt: true,
  recurrentAbonnementMode: true, recurrentAbonnementValeur: true, recurrentLocationMode: true, recurrentLocationValeur: true,
  retractationAnnuleCommission: true,
} as const;

function dateColonne(jour: string): Date {
  return new Date(`${jour}T00:00:00.000Z`);
}

// Ligne des réglages de rémunération, créée avec ses valeurs par défaut si elle manque, pour que le verrou des écritures porte
// toujours sur une ligne.
async function assurerReglagesRemuneration() {
  await upsertSingleton(() => prisma.parametresRemuneration.upsert({
    where: { id: 'singleton' }, update: {}, create: { id: 'singleton' },
  }));
}

// Réponse d'une écriture : refus métier, saisie de barème ou de montant invalide, garde de la base ou unicité perdue entre la
// lecture et l'écriture ; sinon message générique sans détail interne.
function repondreErreur(res: Response, error: unknown, generique: string) {
  if (error instanceof RefusPlanCommercial) return res.status(error.statut).json({ error: error.message });
  if (error instanceof SaisieRemunerationInvalide) return res.status(400).json({ error: error.message });
  const message = String((error as { message?: string })?.message ?? '');
  if (message.includes('PlanCommercial_nom_casse_key')) return res.status(409).json({ error: REFUS_NOM_PLAN_PRIS });
  if (message.includes('VersionPlanCommercial_planId_dateEffet_key') || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && JSON.stringify(error.meta ?? {}).includes('dateEffet') && message.includes('VersionPlanCommercial'))) {
    return res.status(409).json({ error: REFUS_VERSION_MEME_JOUR });
  }
  if (message.includes('AttributionPlanCommercial_commercialId_dateEffet_key') || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && message.includes('AttributionPlanCommercial'))) {
    return res.status(409).json({ error: REFUS_ATTRIBUTION_MEME_JOUR });
  }
  if (message.includes('Une version de plan commercial prend effet au plus tôt le lendemain')) return res.status(400).json({ error: REFUS_VERSION_PASSEE });
  if (message.includes('Une version de plan commercial déjà en vigueur')) return res.status(409).json({ error: REFUS_VERSION_SUPPRESSION });
  if (message.includes('La première version d\'un plan commercial')) return res.status(409).json({ error: REFUS_PREMIERE_VERSION });
  if (message.includes('Une attribution de plan commercial prend effet au plus tôt le lendemain')) return res.status(400).json({ error: REFUS_ATTRIBUTION_PASSEE });
  if (message.includes('Une attribution de plan commercial suit une version')) return res.status(400).json({ error: REFUS_ATTRIBUTION_AVANT_VERSION });
  if (message.includes('Une attribution de plan commercial déjà en vigueur')) return res.status(409).json({ error: REFUS_ATTRIBUTION_SUPPRESSION });
  return res.status(500).json({ error: generique });
}

async function lirePlans() {
  const plans = await prisma.planCommercial.findMany({
    orderBy: { nom: 'asc' },
    select: { id: true, nom: true, actif: true, createdAt: true, versions: { select: SELECT_VERSION, orderBy: { dateEffet: 'asc' } } },
  });
  return plans.map((p) => ({ ...p, versions: p.versions.map(versionLisible) }));
}

async function lireAttributions(where: Prisma.AttributionPlanCommercialWhereInput = {}) {
  const attributions = await prisma.attributionPlanCommercial.findMany({
    where,
    orderBy: [{ commercialId: 'asc' }, { dateEffet: 'asc' }],
    select: { id: true, dateEffet: true, createdAt: true, commercial: { select: { id: true, name: true, actif: true } }, plan: { select: { id: true, nom: true } } },
  });
  return attributions.map((a) => ({ ...a, dateEffet: jourDe(a.dateEffet) }));
}

const SELECTION_REGLAGES = { commissionFaitGenerateur: true, commissionJourCoupure: true, commercialObligatoireDevis: true } as const;

async function lireReglages() {
  const r = await prisma.parametresRemuneration.findUnique({ where: { id: 'singleton' }, select: SELECTION_REGLAGES });
  // Ligne absente : le commercial du devis est exigé, comme la valeur par défaut de la colonne (sous-lot I-1c).
  return { faitGenerateur: r?.commissionFaitGenerateur ?? null, jourCoupure: r?.commissionJourCoupure ?? null, commercialObligatoireDevis: r?.commercialObligatoireDevis ?? true };
}

// Plan relu sous verrou de la ligne (désactivation, version), ou refus 404.
async function lirePlanVerrouille(tx: Prisma.TransactionClient, id: string) {
  const [ligne] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "PlanCommercial" WHERE "id" = ${id} FOR UPDATE`);
  if (!ligne) throw new RefusPlanCommercial(404, REFUS_PLAN_INTROUVABLE);
  return tx.planCommercial.findUniqueOrThrow({ where: { id }, select: { id: true, nom: true, actif: true } });
}

// Le plan est-il attribué aujourd'hui (attribution en vigueur d'un commercial) ou à une date à venir ? Un compte désactivé ou
// sorti des commerciaux ne compte pas : il ne peut plus recevoir d'autre plan, et ses attributions à venir sont annulées.
async function planAttribue(tx: Prisma.TransactionClient, planId: string, jour: string): Promise<boolean> {
  const commerciaux = (await tx.attributionPlanCommercial.findMany({
    where: { planId }, select: { commercialId: true, commercial: { select: { role: true, estCommercial: true, actif: true } } }, distinct: ['commercialId'],
  })).filter((a) => a.commercial.actif && isCommercialLike(a.commercial));
  if (await tx.attributionPlanCommercial.count({ where: { planId, commercialId: { in: commerciaux.map((a) => a.commercialId) }, dateEffet: { gt: dateColonne(jour) } } })) return true;
  for (const { commercialId } of commerciaux) {
    const passees = await tx.attributionPlanCommercial.findMany({ where: { commercialId, dateEffet: { lte: dateColonne(jour) } }, select: { planId: true, dateEffet: true } });
    if (enVigueur(passees.map((a) => ({ planId: a.planId, dateEffet: jourDe(a.dateEffet) })), jour)?.planId === planId) return true;
  }
  return false;
}

// Le compte a-t-il ce plan aujourd'hui (attribution en vigueur) ou à une date à venir ? Une nouvelle version, ou la suppression
// d'une version à venir, change la rémunération de qui a le plan : elle est refusée à celui qui l'a, comme l'attribution à
// soi-même (audit de cohérence de #1081, R1 ; choix par défaut, le plus restrictif, à confirmer : règle 5 de la méthode).
async function planDuCompte(tx: Prisma.TransactionClient, planId: string, compteId: string, jour: string): Promise<boolean> {
  const attributions = (await tx.attributionPlanCommercial.findMany({ where: { commercialId: compteId }, select: { planId: true, dateEffet: true } }))
    .map((a) => ({ planId: a.planId, dateEffet: jourDe(a.dateEffet) }));
  if (attributions.some((a) => a.dateEffet > jour && a.planId === planId)) return true;
  return enVigueur(attributions, jour)?.planId === planId;
}

export function enregistrerRoutesPlansCommerciaux(app: Express): void {
  // Plans (versions comprises), attributions de tous les commerciaux, réglages du fait générateur et du jour de coupure, et liste
  // des commerciaux (comptes commerciaux, et administrateurs « aussi commercial »), actifs ou non, pour l'écran d'attribution.
  // Dernier mois arrêté (clé et dernier jour, sans montant) : durée du premier mois ouvert donnée par l'alerte au changement du
  // jour de coupure (sous-lot I-3d ; Q-I-19 ; R-1102-4 (d) de l'avis de l'expert-comptable sur #1102).
  app.get('/api/plans-commerciaux', ...lecture, async (_req, res) => {
    try {
      const [plans, attributions, reglages, commerciaux, jour, arrete] = await Promise.all([
        lirePlans(), lireAttributions(), lireReglages(),
        prisma.user.findMany({ where: { OR: COMMERCIAL_OR_FILTER }, select: { id: true, name: true, actif: true }, orderBy: { name: 'asc' } }),
        jourSociete(),
        prisma.arreteCommission.findFirst({ orderBy: { mois: 'desc' }, select: { mois: true, dernierJour: true } }),
      ]);
      const dernierArrete = arrete ? { mois: arrete.mois, dernierJour: dateSeuleEnJourCivil(arrete.dernierJour) } : null;
      res.json({ jour, reglages, dernierArrete, plans, attributions, commerciaux });
    } catch {
      res.status(500).json({ error: 'Lecture des plans commerciaux impossible.' });
    }
  });

  // Plan en vigueur du commercial connecté (version comprise) et changements déjà prévus (attributions et versions à venir).
  app.get('/api/plans-commerciaux/mon-plan', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthRequest).user!;
      const compte = await prisma.user.findUnique({ where: { id: authUser.id }, select: { role: true, estCommercial: true } });
      if (!compte || !isCommercialLike(compte)) return res.status(403).json({ error: REFUS_PAS_COMMERCIAL });
      const [attributions, jour, reglages] = await Promise.all([lireAttributions({ commercialId: authUser.id }), jourSociete(), lireReglages()]);
      const attribution = enVigueur(attributions, jour);
      const planIds = [...new Set(attributions.filter((a) => a.dateEffet >= (attribution?.dateEffet ?? '')).map((a) => a.plan?.id).filter((id): id is string => !!id))];
      const versions = (await prisma.versionPlanCommercial.findMany({ where: { planId: { in: planIds } }, select: SELECT_VERSION, orderBy: { dateEffet: 'asc' } }))
        .map((v) => ({ ...versionLisible(v), planId: v.planId }));
      const versionEnVigueur = attribution?.plan ? enVigueur(versions.filter((v) => v.planId === attribution.plan!.id), jour) : null;
      res.json({
        jour,
        // Fait générateur et jour de coupure, réglages de la société qui valent pour tous les commerciaux (sous-lot I-3d ;
        // recommandation de l'avis de l'expert-comptable sur I-1a et I-1b, M12) ; le réglage du commercial obligatoire n'est pas rendu.
        reglages: { faitGenerateur: reglages.faitGenerateur, jourCoupure: reglages.jourCoupure },
        attribution: attribution ? { dateEffet: attribution.dateEffet, plan: attribution.plan } : null,
        version: versionEnVigueur,
        attributionsAVenir: attributions.filter((a) => a.dateEffet > jour).map((a) => ({ dateEffet: a.dateEffet, plan: a.plan })),
        versionsAVenir: versions.filter((v) => v.dateEffet > jour),
      });
    } catch {
      res.status(500).json({ error: 'Lecture de votre plan commercial impossible.' });
    }
  });

  // Création d'un plan avec sa première version.
  app.post('/api/plans-commerciaux', ...ecriture, async (req, res) => {
    try {
      const corps = (req.body ?? {}) as Record<string, unknown>;
      const nom = lireNomPlan(corps.nom);
      const versionCorps = (corps.version && typeof corps.version === 'object' ? corps.version : {}) as Record<string, unknown>;
      const dateEffet = lireDateEffet(versionCorps.dateEffet);
      const contenu = lireContenuVersion(versionCorps);
      const jour = await jourSociete();
      if (dateEffet <= jour) throw new RefusPlanCommercial(400, REFUS_VERSION_PASSEE);
      await assurerReglagesRemuneration();
      const authUser = (req as AuthRequest).user!;
      const plan = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const [homonyme] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "PlanCommercial" WHERE lower(btrim("nom")) = lower(${nom}) LIMIT 1`);
        if (homonyme) throw new RefusPlanCommercial(409, REFUS_NOM_PLAN_PRIS);
        const cree = await tx.planCommercial.create({ data: { nom, createdById: authUser.id }, select: { id: true, nom: true } });
        await tx.versionPlanCommercial.create({ data: { planId: cree.id, dateEffet: dateColonne(dateEffet), ...contenu, createdById: authUser.id } });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'CREATION', cibleId: cree.id, cibleLibelle: cree.nom,
          apres: { plan: nom, dateEffet, ...contenu },
          detail: `Plan commercial « ${nom} » créé, première version en vigueur à partir du ${dateEffet.split('-').reverse().join('-')}.`,
        });
        return cree;
      });
      const plans = await lirePlans();
      res.status(201).json(plans.find((p) => p.id === plan.id));
    } catch (error) {
      repondreErreur(res, error, 'Création du plan commercial impossible.');
    }
  });

  // Nom et activation d'un plan. Un plan attribué aujourd'hui ou à une date à venir ne se désactive pas.
  app.patch('/api/plans-commerciaux/:id', ...ecriture, async (req, res) => {
    try {
      const corps = (req.body ?? {}) as Record<string, unknown>;
      const data: { nom?: string; actif?: boolean } = {};
      if ('nom' in corps) data.nom = lireNomPlan(corps.nom);
      if ('actif' in corps) {
        if (typeof corps.actif !== 'boolean') throw new RefusPlanCommercial(400, 'L’activation du plan est oui ou non.');
        data.actif = corps.actif;
      }
      const jour = await jourSociete();
      await assurerReglagesRemuneration();
      await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const avant = await lirePlanVerrouille(tx, String(req.params.id));
        if (data.nom !== undefined) {
          const [homonyme] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "PlanCommercial" WHERE lower(btrim("nom")) = lower(${data.nom}) AND "id" <> ${avant.id} LIMIT 1`);
          if (homonyme) throw new RefusPlanCommercial(409, REFUS_NOM_PLAN_PRIS);
        }
        if (data.actif === false && avant.actif && (await planAttribue(tx, avant.id, jour))) throw new RefusPlanCommercial(409, REFUS_PLAN_ATTRIBUE);
        const apres = await tx.planCommercial.update({ where: { id: avant.id }, data, select: { id: true, nom: true, actif: true } });
        const changements = changementsJournal(avant, apres, ['nom', 'actif']);
        if (changements) {
          const action = 'actif' in changements.apres && Object.keys(changements.apres).length === 1 ? (apres.actif ? 'REACTIVATION' : 'DESACTIVATION') : 'MODIFICATION';
          await journaliserAdministration(tx, req as AuthRequest, { domaine: 'REGLAGES', type: 'REMUNERATION', action, cibleId: apres.id, cibleLibelle: apres.nom, ...changements });
        }
      });
      const plans = await lirePlans();
      res.json(plans.find((p) => p.id === String(req.params.id)));
    } catch (error) {
      repondreErreur(res, error, 'Modification du plan commercial impossible.');
    }
  });

  // Nouvelle version d'un plan actif, en vigueur à partir d'une date (au plus tôt le lendemain, Q-I-15).
  app.post('/api/plans-commerciaux/:id/versions', ...ecriture, async (req, res) => {
    try {
      const corps = (req.body ?? {}) as Record<string, unknown>;
      const dateEffet = lireDateEffet(corps.dateEffet);
      const contenu = lireContenuVersion(corps);
      const jour = await jourSociete();
      if (dateEffet <= jour) throw new RefusPlanCommercial(400, REFUS_VERSION_PASSEE);
      await assurerReglagesRemuneration();
      await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const plan = await lirePlanVerrouille(tx, String(req.params.id));
        if (!plan.actif) throw new RefusPlanCommercial(409, REFUS_PLAN_DESACTIVE);
        if (await planDuCompte(tx, plan.id, (req as AuthRequest).user!.id, jour)) throw new RefusPlanCommercial(403, REFUS_VERSION_SOI);
        if (await tx.versionPlanCommercial.count({ where: { planId: plan.id, dateEffet: dateColonne(dateEffet) } })) throw new RefusPlanCommercial(409, REFUS_VERSION_MEME_JOUR);
        await tx.versionPlanCommercial.create({ data: { planId: plan.id, dateEffet: dateColonne(dateEffet), ...contenu, createdById: (req as AuthRequest).user!.id } });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'VERSION_PLAN', cibleId: plan.id, cibleLibelle: plan.nom,
          apres: { dateEffet, ...contenu },
          detail: `Nouvelle version du plan commercial « ${plan.nom} », en vigueur à partir du ${dateEffet.split('-').reverse().join('-')}.`,
        });
      });
      const plans = await lirePlans();
      res.status(201).json(plans.find((p) => p.id === String(req.params.id)));
    } catch (error) {
      repondreErreur(res, error, 'Création de la version impossible.');
    }
  });

  // Suppression d'une version à venir (jamais la première du plan, jamais une version déjà en vigueur ou passée).
  app.delete('/api/plans-commerciaux/:id/versions/:versionId', ...ecriture, async (req, res) => {
    try {
      const jour = await jourSociete();
      await assurerReglagesRemuneration();
      await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const plan = await lirePlanVerrouille(tx, String(req.params.id));
        if (await planDuCompte(tx, plan.id, (req as AuthRequest).user!.id, jour)) throw new RefusPlanCommercial(403, REFUS_VERSION_SOI);
        const version = await tx.versionPlanCommercial.findFirst({ where: { id: String(req.params.versionId), planId: plan.id }, select: SELECT_VERSION });
        if (!version) throw new RefusPlanCommercial(404, 'Version introuvable.');
        if (jourDe(version.dateEffet) <= jour) throw new RefusPlanCommercial(409, REFUS_VERSION_SUPPRESSION);
        if (!(await tx.versionPlanCommercial.count({ where: { planId: plan.id, dateEffet: { lt: version.dateEffet } } }))) throw new RefusPlanCommercial(409, REFUS_PREMIERE_VERSION);
        await tx.versionPlanCommercial.delete({ where: { id: version.id } });
        const lisible = versionLisible(version);
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'SUPPRESSION', cibleId: plan.id, cibleLibelle: plan.nom,
          avant: { dateEffet: lisible.dateEffet, baremeStandard: lisible.baremeStandard, baremeReduit: lisible.baremeReduit, objectifCaMensuel: lisible.objectifCaMensuel, primeObjectifCa: lisible.primeObjectifCa, objectifMargeMensuel: lisible.objectifMargeMensuel, primeObjectifMarge: lisible.primeObjectifMarge, primeSuiviAdministratif: lisible.primeSuiviAdministratif,
            recurrentAbonnementMode: lisible.recurrentAbonnementMode, recurrentAbonnementValeur: lisible.recurrentAbonnementValeur,
            recurrentLocationMode: lisible.recurrentLocationMode, recurrentLocationValeur: lisible.recurrentLocationValeur,
            retractationAnnuleCommission: lisible.retractationAnnuleCommission },
          detail: `Version à venir du plan commercial « ${plan.nom} » supprimée (elle devait prendre effet le ${lisible.dateEffet.split('-').reverse().join('-')}).`,
        });
      });
      const plans = await lirePlans();
      res.json(plans.find((p) => p.id === String(req.params.id)));
    } catch (error) {
      repondreErreur(res, error, 'Suppression de la version impossible.');
    }
  });

  // Attribution d'un plan à un commercial à partir d'une date (au plus tôt le lendemain, Q-I-15) ; planId vide : retrait du plan à
  // partir de cette date. Refusée à soi-même, à un compte qui n'est pas un commercial actif, pour un plan désactivé.
  app.post('/api/plans-commerciaux/attributions', ...ecriture, async (req, res) => {
    try {
      const corps = (req.body ?? {}) as Record<string, unknown>;
      const authUser = (req as AuthRequest).user!;
      const commercialId = typeof corps.commercialId === 'string' ? corps.commercialId : '';
      const planId = corps.planId === null || corps.planId === undefined || corps.planId === '' ? null : String(corps.planId);
      const dateEffet = lireDateEffet(corps.dateEffet);
      const jour = await jourSociete();
      if (dateEffet <= jour) throw new RefusPlanCommercial(400, REFUS_ATTRIBUTION_PASSEE);
      if (commercialId && commercialId === authUser.id) throw new RefusPlanCommercial(403, REFUS_ATTRIBUTION_SOI);
      await assurerReglagesRemuneration();
      const cree = await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const [ligne] = commercialId ? await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "User" WHERE "id" = ${commercialId} FOR SHARE`) : [];
        const compte = ligne ? await tx.user.findUnique({ where: { id: commercialId }, select: { id: true, name: true, role: true, estCommercial: true, actif: true } }) : null;
        if (!compte || !compte.actif || !isCommercialLike(compte)) throw new RefusPlanCommercial(400, REFUS_COMMERCIAL_INTROUVABLE);
        let plan: { id: string; nom: string } | null = null;
        if (planId) {
          const lu = await lirePlanVerrouille(tx, planId).catch((e) => { if (e instanceof RefusPlanCommercial) throw new RefusPlanCommercial(400, REFUS_PLAN_INTROUVABLE); throw e; });
          if (!lu.actif) throw new RefusPlanCommercial(400, REFUS_PLAN_DESACTIVE);
          if (!(await tx.versionPlanCommercial.count({ where: { planId: lu.id, dateEffet: { lte: dateColonne(dateEffet) } } }))) throw new RefusPlanCommercial(400, REFUS_ATTRIBUTION_AVANT_VERSION);
          plan = { id: lu.id, nom: lu.nom };
        }
        const existantes = (await tx.attributionPlanCommercial.findMany({ where: { commercialId: compte.id }, select: { planId: true, dateEffet: true } }))
          .map((a) => ({ planId: a.planId, dateEffet: jourDe(a.dateEffet) }));
        if (existantes.some((a) => a.dateEffet === dateEffet)) throw new RefusPlanCommercial(409, REFUS_ATTRIBUTION_MEME_JOUR);
        if ((enVigueur(existantes, dateEffet)?.planId ?? null) === (plan?.id ?? null)) throw new RefusPlanCommercial(409, REFUS_ATTRIBUTION_INCHANGEE);
        const attribution = await tx.attributionPlanCommercial.create({ data: { commercialId: compte.id, planId: plan?.id ?? null, dateEffet: dateColonne(dateEffet), createdById: authUser.id }, select: { id: true } });
        const jourFr = dateEffet.split('-').reverse().join('-');
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: plan ? 'ATTRIBUTION_PLAN' : 'RETRAIT_PLAN', cibleId: compte.id, cibleLibelle: compte.name,
          apres: { dateEffet, plan: plan?.nom ?? null },
          detail: plan ? `Plan commercial « ${plan.nom} » attribué à ${compte.name} à partir du ${jourFr}.` : `Plus de plan commercial pour ${compte.name} à partir du ${jourFr}.`,
          concerneSuperAdmin: isSuperAdminRole(compte.role),
        });
        return attribution;
      });
      const [attribution] = await lireAttributions({ id: cree.id });
      res.status(201).json(attribution);
    } catch (error) {
      repondreErreur(res, error, 'Attribution du plan commercial impossible.');
    }
  });

  // Suppression d'une attribution à venir (jamais une attribution déjà en vigueur ou passée).
  app.delete('/api/plans-commerciaux/attributions/:id', ...ecriture, async (req, res) => {
    try {
      const jour = await jourSociete();
      await assurerReglagesRemuneration();
      await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const attribution = await tx.attributionPlanCommercial.findUnique({
          where: { id: String(req.params.id) },
          select: { id: true, dateEffet: true, plan: { select: { nom: true } }, commercial: { select: { id: true, name: true, role: true } } },
        });
        if (!attribution) throw new RefusPlanCommercial(404, 'Attribution introuvable.');
        if (attribution.commercial.id === (req as AuthRequest).user!.id) throw new RefusPlanCommercial(403, REFUS_ATTRIBUTION_SOI_ANNULATION);
        const dateEffet = jourDe(attribution.dateEffet);
        if (dateEffet <= jour) throw new RefusPlanCommercial(409, REFUS_ATTRIBUTION_SUPPRESSION);
        await tx.attributionPlanCommercial.delete({ where: { id: attribution.id } });
        await journaliserAdministration(tx, req as AuthRequest, {
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'SUPPRESSION', cibleId: attribution.commercial.id, cibleLibelle: attribution.commercial.name,
          avant: { dateEffet, plan: attribution.plan?.nom ?? null },
          detail: `Attribution à venir annulée pour ${attribution.commercial.name} (elle devait prendre effet le ${dateEffet.split('-').reverse().join('-')}).`,
          concerneSuperAdmin: isSuperAdminRole(attribution.commercial.role),
        });
      });
      res.status(204).end();
    } catch (error) {
      repondreErreur(res, error, 'Suppression de l’attribution impossible.');
    }
  });

  // Fait générateur des commissions et jour de coupure (réglages généraux, vides à l'installation). Tant qu'aucune commission n'est
  // calculée ni aucun mois arrêté (sous-lot I-2), un changement ne déplace aucun montant. Avec eux, le commercial obligatoire
  // pour signer un devis (sous-lot I-1c, activé par défaut).
  app.put('/api/plans-commerciaux/reglages', ...ecriture, async (req, res) => {
    try {
      const corps = (req.body ?? {}) as Record<string, unknown>;
      // Les deux réglages sont attendus : un corps vide ou incomplet ne les efface pas par mégarde.
      if (!('faitGenerateur' in corps) || !('jourCoupure' in corps)) throw new RefusPlanCommercial(400, REFUS_REGLAGES_INCOMPLETS);
      const data: { commissionFaitGenerateur: string | null; commissionJourCoupure: number | null; commercialObligatoireDevis?: boolean } = {
        commissionFaitGenerateur: lireFaitGenerateur(corps.faitGenerateur), commissionJourCoupure: lireJourCoupure(corps.jourCoupure),
      };
      // Commercial obligatoire pour signer un devis (sous-lot I-1c) : facultatif dans le corps ; absent, il ne change pas.
      if ('commercialObligatoireDevis' in corps) {
        if (typeof corps.commercialObligatoireDevis !== 'boolean') throw new RefusPlanCommercial(400, 'Le réglage « commercial obligatoire pour signer un devis » est oui ou non.');
        data.commercialObligatoireDevis = corps.commercialObligatoireDevis;
      }
      await assurerReglagesRemuneration();
      await transactionVerifiee(async (tx) => {
        await verrouillerReglage(tx, 'ParametresRemuneration');
        const avant = await tx.parametresRemuneration.findUniqueOrThrow({ where: { id: 'singleton' }, select: SELECTION_REGLAGES });
        const apres = await tx.parametresRemuneration.update({ where: { id: 'singleton' }, data, select: SELECTION_REGLAGES });
        const changements = changementsJournal(avant, apres, Object.keys(data));
        if (changements) await journaliserAdministration(tx, req as AuthRequest, { domaine: 'REGLAGES', type: 'REMUNERATION', action: 'MODIFICATION', ...changements });
      });
      res.json(await lireReglages());
    } catch (error) {
      repondreErreur(res, error, 'Modification des réglages des commissions impossible.');
    }
  });
}
