import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents, requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { dateSeuleEnJourCivil } from '../../commun/dates';
import { FactureInvalideError, centimesTtcLigne, decimalToNumber } from '../../commun/montants';
import { cleEnvoiValide } from '../../commun/validation';
import { ImputationIncompletError } from '../comptabilite/metier';
import { IdentiteEmetteurIncompleteError } from '../documents/identite';
import { soldesFactures } from '../reglements/metier';
import { aujourdhuiSociete } from '../contratsRecurrents/metier';
import { type ContratPourEcheancier, type LignePourEcheancier, EcheancierHorsLimites, borneSommesDues, calculerEcheancier } from '../contratsRecurrents/echeancier';
import { ecartConcordance, jourFr } from '../contratsRecurrents/facturationCalcul';
import {
  type AvoirAnterieur, AvoirResiliationIncalculable, calculerAvoirResiliation, traceAvoirResiliation,
} from '../contratsRecurrents/avoirResiliationCalcul';
import { ControleFactureElectroniqueRefuse } from './controleFactureElectronique';
import { transactionEmission } from './emission';
import { REFUS_DELAI_EMISSION, ValidateurOfficielMuet, estTransactionExpiree } from './validateurOfficiel';
import { NumerotationRefusee } from './numerotation';
import { FactureRattachementRefuse, factureInclude, ventilationFacture } from './metier';
import { pieceVisible } from './droits';
import { emettreAvoirPartielChiffre } from './emissionAvoirPartiel';

// Avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (lot K-3a-2b ; réserve R-1010-1 de
// l'avis de l'expert-comptable sur #1010 ; avis sur le cadrage du 23-12-2026, RC-1 à RC-6). « La lister jusqu'à son avoir »
// (réponse de Nelson du 22-12-2026 à 20:58:40 UTC) : une personne déclenche l'avoir depuis la fiche du contrat, jamais Iris.
// Calcul : contratsRecurrents/avoirResiliationCalcul.ts (facturé moins dû recalculé ; TVA par différence du reste).
// - Routes : aperçu (GET, sans écriture) et émission (POST, clé d'envoi facultative), sur une facture d'échéance émise ou
//   réglée dont le contrat a une résiliation notée, à partir de la date d'effet (comme la clôture ; choix par défaut, à
//   confirmer). Le jour de l'effet, l'annulation de la résiliation reste possible : la première validée l'emporte, l'autre
//   est refusée (verrous ci-dessous, et garde en base garder_resiliation_creditee).
// - Comptes : ceux qui gèrent les contrats récurrents et les factures (requireGestionContratsRecurrents +
//   requireGestionFactures, comme l'abandon d'un brouillon d'échéance), dans leur périmètre (pieceVisible : une facture hors
//   du périmètre de l'assistante technique lui répond 404). Aucun droit nouveau.
// - Verrous : la facture (FOR UPDATE), puis le contrat (FOR SHARE), puis la séquence des avoirs, comme l'émission et
//   l'abandon (B2 du contrôle du cadrage) ; l'annulation de la résiliation et la clôture (contrat FOR UPDATE) attendent la fin
//   de l'avoir, puis voient l'échéance créditée.
// - Concordance : l'échéancier recalculé sans la résiliation doit donner exactement les échéances concernées (ecartConcordance)
//   ; sinon 409, et l'avoir partiel saisi reste ouvert sur cette facture (RC-6 : aucune impasse). Garde de sûreté : aucune voie
//   ne modifie un contrat facturé, ses options ni une ligne facturée (gardes en base garder_contrat_recurrent_facture,
//   garder_resiliation_contrat_recurrent, garder_ligne_contrat_recurrent_facturee ; une augmentation clôt la ligne et en ouvre
//   une autre).
// - Avoirs déjà émis : aucune déduction présumée ; la personne désigne ceux qui créditent déjà cette part (QA de l'avis, options
//   (c) et (d) ; question posée à Nelson le 23-12-2026). Un avoir désigné inconnu de la facture répond 400.
// - Rejeu (même demande : même facture, même compte, crédit fait par cette route) : l'avoir déjà émis, ou le crédit sans avoir
//   déjà noté, est rendu en 200 avec `dejaEnregistre`, sans rien écrire ; une clé servie ailleurs répond 409.
export const REFUS_NATURE_AVOIR_RESILIATION = 'Seule une facture d’échéance d’un contrat récurrent reçoit l’avoir de la part après la date d’effet d’une résiliation.';
export const REFUS_BROUILLON_AVOIR_RESILIATION = 'Ce brouillon n’est pas émis : abandonnez-le, puis facturez la période raccourcie.';
export const REFUS_ANNULEE_AVOIR_RESILIATION = 'Cette facture est annulée par son avoir total : il ne reste rien à créditer.';
export const REFUS_STATUT_AVOIR_RESILIATION = 'Seule une facture émise ou réglée reçoit l’avoir de la part après la date d’effet.';
export const REFUS_SANS_RESILIATION = 'Le contrat de cette facture n’a pas de résiliation notée.';
export const REFUS_RIEN_A_CREDITER = 'Aucune période de cette facture n’est facturée au-delà de la date d’effet de la résiliation, ou sa part est déjà créditée.';
// Facturation jusqu'au terme (lot K-3a-3a) : seule la part après le terme de l'engagement se crédite.
export const REFUS_RIEN_A_CREDITER_TERME = 'Aucune période de cette facture n’est facturée au-delà du terme de l’engagement, facturé jusqu’au terme, ou sa part est déjà créditée.';
export const REFUS_CONTRAT_NON_ACTIF = 'Le contrat de cette facture n’est plus actif.';
export const REFUS_CLE_AVOIR_RESILIATION = 'Cette clé d’envoi a déjà servi pour une autre demande d’avoir : rouvrez le formulaire.';
export const REFUS_DESIGNES = 'Un avoir désigné n’est pas un avoir partiel émis de cette facture.';
export const REFUS_APERCU_PERIME = 'Le montant de l’avoir a changé depuis l’aperçu : relisez-le avant de l’émettre.';
export const REFUS_TOTAL_ATTENDU = 'Total attendu de l’avoir invalide : rouvrez l’aperçu.';
export const refusAvantEffet = (effet: string) => `L’avoir de la part après la date d’effet s’émet à partir du ${jourFr(effet)}, date d’effet de la résiliation.`;
export const refusConcordanceAvoirResiliation = (designation: string, periodeDebut: string) => `Les montants de cette facture ne concordent plus avec l’échéancier du contrat (ligne « ${designation} », période commençant le ${jourFr(periodeDebut)}) : l’avoir de la part après la date d’effet ne se calcule pas. Signalez-le à l’administration ; un avoir partiel saisi reste possible sur cette facture.`;
// Avoir partiel saisi, et refus de l'avoir total d'une facture réglée, tant que la part après la date d'effet n'est pas
// créditée (QE de l'avis sur le cadrage ; textes proposés par l'expert-comptable, choix par défaut, à confirmer).
export const refusAvoirGeneriqueBloque = (effet: string) => `Cette facture couvre une période au-delà de la date d’effet de la résiliation du contrat : créditez d’abord cette part depuis la fiche du contrat (à partir du ${jourFr(effet)}). Un autre avoir partiel sera ensuite possible.`;
export const refusReglementPartApresEffet = (effet: string) => `Cette facture a reçu un règlement : elle ne s’annule pas en totalité. À partir du ${jourFr(effet)}, créditez la part après la date d’effet de la résiliation depuis la fiche du contrat ; ne contre-passez pas un règlement réellement reçu (seul un règlement saisi par erreur se contre-passe, par l’administration).`;

const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
const refuser = (statut: number, message: string): never => { throw new FactureRattachementRefuse(statut, message); };

const INCLUDE_FACTURE = {
  lignes: { orderBy: { ordre: 'asc' as const } },
  ventilationTva: true,
  avoirs: { where: { type: 'AVOIR', estAvoirAnnulation: false }, include: { lignes: true, ventilationTva: true }, orderBy: [{ dateEmission: 'asc' as const }, { numero: 'asc' as const }] },
  echeancesFacturees: { include: { creditee: { select: { id: true } }, contratRecurrentLigne: { select: { designation: true } } } },
} satisfies Prisma.FactureInclude;
type FactureLue = Prisma.FactureGetPayload<{ include: typeof INCLUDE_FACTURE }>;

// Échéances d'une facture d'échéance encore à créditer : non annulées, non créditées, finies après la borne des sommes dues
// (la date d'effet ; le terme de l'engagement avec la facturation jusqu'au terme, lot K-3a-3a, B5 du contrôle du cadrage).
const echeancesACrediter = (facture: Pick<FactureLue, 'echeancesFacturees'>, borne: string) =>
  facture.echeancesFacturees.filter((e) => !e.annulee && !e.creditee && jour(e.fin) > borne);

// Échéances concernées concordantes avec l'échéancier recalculé sans la résiliation : null si elles concordent, sinon l'écart.
function ecartDesEcheances(contrat: ContratPourEcheancier & { lignes: LignePourEcheancier[] }, concernees: FactureLue['echeancesFacturees'], aujourdhui: string) {
  const periodes = calculerEcheancier({ ...contrat, resiliationEffetLe: null }, contrat.lignes, aujourdhui).periodes;
  return ecartConcordance(periodes, concernees.map((e) => ({
    contratRecurrentLigneId: e.contratRecurrentLigneId, designation: e.contratRecurrentLigne.designation, periodeDebut: jour(e.periodeDebut),
    debut: jour(e.debut), fin: jour(e.fin), montantHt: e.montantHt, montantBaseHt: e.montantBaseHt, remiseHt: e.remiseHt, regularisation: e.regularisation,
  })));
}

// Blocage de l'avoir partiel saisi et texte du refus de l'avoir total d'une facture réglée (QE) : la date d'effet si la facture
// porte une part au-delà de la date d'effet, concordante, non encore créditée ; null sinon (en particulier si elle ne concorde
// pas : l'avoir saisi reste alors la voie, RC-6). Sous le verrou de la facture pris par l'appelant ; contrat en partage.
export async function partApresEffetACrediter(tx: Prisma.TransactionClient, factureId: string): Promise<string | null> {
  const facture = await tx.facture.findUnique({ where: { id: factureId }, select: { type: true, origine: true, contratRecurrentId: true, echeancesFacturees: INCLUDE_FACTURE.echeancesFacturees } });
  if (!facture || facture.type !== 'FACTURE' || facture.origine !== 'CONTRAT_RECURRENT' || !facture.contratRecurrentId) return null;
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${facture.contratRecurrentId} FOR SHARE`);
  const contrat = await tx.contratRecurrent.findUnique({ where: { id: facture.contratRecurrentId }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
  if (!contrat?.resiliationEffetLe) return null;
  const effet = jour(contrat.resiliationEffetLe);
  const concernees = echeancesACrediter(facture, borneSommesDues(contrat) as string);
  if (!concernees.length) return null;
  try {
    if (ecartDesEcheances(contrat, concernees, await aujourdhuiSociete(tx))) return null;
  } catch (error) {
    if (error instanceof EcheancierHorsLimites) return null;
    throw error;
  }
  return effet;
}

// Lecture et calcul, communs à l'aperçu et à l'émission. `verrouiller` : facture FOR UPDATE puis contrat FOR SHARE.
async function preparer(tx: Prisma.TransactionClient, factureId: string, role: string | undefined, designesBruts: unknown, verrouiller: boolean) {
  if (verrouiller) await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${factureId} FOR UPDATE`;
  const facture = await tx.facture.findFirst({ where: pieceVisible(factureId, role), include: INCLUDE_FACTURE });
  if (!facture) return refuser(404, 'Facture introuvable.');
  if (facture.type !== 'FACTURE' || facture.origine !== 'CONTRAT_RECURRENT' || !facture.contratRecurrentId) return refuser(409, REFUS_NATURE_AVOIR_RESILIATION);
  if (facture.statut === 'BROUILLON') return refuser(409, REFUS_BROUILLON_AVOIR_RESILIATION);
  if (facture.statut === 'ANNULEE') return refuser(409, REFUS_ANNULEE_AVOIR_RESILIATION);
  if (!['EMISE', 'REGLEE'].includes(facture.statut)) return refuser(409, REFUS_STATUT_AVOIR_RESILIATION);
  if (verrouiller) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${facture.contratRecurrentId} FOR SHARE`);
  const contrat = await tx.contratRecurrent.findUniqueOrThrow({ where: { id: facture.contratRecurrentId }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
  if (!contrat.resiliationEffetLe) return refuser(409, REFUS_SANS_RESILIATION);
  const effet = jour(contrat.resiliationEffetLe);
  const borne = borneSommesDues(contrat) as string;
  // Terme de l'engagement, quand il est la borne (facturation jusqu'au terme) : il nomme la part créditée.
  const terme = borne !== effet ? borne : null;
  const concernees = echeancesACrediter(facture, borne);
  if (!concernees.length) return refuser(409, terme ? REFUS_RIEN_A_CREDITER_TERME : REFUS_RIEN_A_CREDITER);
  if (contrat.statut !== 'ACTIF') return refuser(409, REFUS_CONTRAT_NON_ACTIF);
  const aujourdhui = await aujourdhuiSociete(tx);
  if (aujourdhui < effet) return refuser(409, refusAvantEffet(effet));
  const designes = designesBruts === undefined || designesBruts === null ? [] : designesBruts;
  if (!Array.isArray(designes) || designes.some((id) => typeof id !== 'string') || new Set(designes).size !== designes.length) return refuser(400, REFUS_DESIGNES);
  const idsAvoirs = new Set(facture.avoirs.map((a) => a.id));
  if (designes.some((id) => !idsAvoirs.has(id))) return refuser(400, REFUS_DESIGNES);
  let periodesAvecResiliation;
  try {
    const ecart = ecartDesEcheances(contrat, concernees, aujourdhui);
    if (ecart) return refuser(409, refusConcordanceAvoirResiliation(ecart.designation, ecart.periodeDebut));
    // Dû jusqu'à la borne (§ 2.6 de l'avis sur le cadrage de K-3a-3 : seul le dû recalculé change).
    periodesAvecResiliation = calculerEcheancier({ ...contrat, resiliationEffetLe: borne }, contrat.lignes, aujourdhui).periodes;
  } catch (error) {
    if (error instanceof EcheancierHorsLimites) return refuser(422, error.message);
    throw error;
  }
  // Dû de chaque échéance : la même ligne dans la même période de l'échéancier raccourci, ou 0 si elle en est absente.
  const duDe = (e: FactureLue['echeancesFacturees'][number]) =>
    periodesAvecResiliation.find((p) => p.debut === jour(e.periodeDebut))?.lignes.find((l) => l.ligneId === e.contratRecurrentLigneId)?.montantHt ?? 0;
  const avoirsAnterieurs: AvoirAnterieur[] = facture.avoirs.map((a) => ({
    id: a.id, numero: a.numero, dateEmission: jour(a.dateEmission), ventilation: ventilationFacture(a), lignes: a.lignes.map((l) => ({ tauxTva: l.tauxTva, nature: l.nature, totalHt: l.totalHt })),
  }));
  const resultat = calculerAvoirResiliation({
    effet,
    terme,
    lignesFacture: facture.lignes.map((l) => ({ id: l.id, ordre: l.ordre, designation: l.designation, nature: l.nature, tauxTva: l.tauxTva, unite: l.unite })),
    ventilationFacture: ventilationFacture(facture),
    echeances: concernees.map((e) => ({ echeanceId: e.id, factureLigneId: e.factureLigneId, debut: jour(e.debut), fin: jour(e.fin), montantHt: e.montantHt, duHt: duDe(e) })),
    avoirsAnterieurs,
    designes: designes as string[],
  });
  return { facture, contrat, effet, borne, terme, concernees, avoirsAnterieurs, designes: designes as string[], resultat };
}
type Preparation = Awaited<ReturnType<typeof preparer>>;

// Corps commun de l'aperçu et de la réponse : la part, le calcul, les avoirs déjà émis et le reste dû de la facture après l'avoir
// (négatif : trop-perçu, à rembourser au client).
async function corpsApercu(tx: Prisma.TransactionClient, p: Preparation) {
  const solde = (await soldesFactures(tx, [p.facture])).get(p.facture.id);
  const resteDuAvant = solde ? new Prisma.Decimal(solde.resteDu) : new Prisma.Decimal(0);
  return {
    factureId: p.facture.id, numeroFacture: p.facture.numero, statutFacture: p.facture.statut, effetLe: p.effet, borneLe: p.borne, termeLe: p.terme,
    echeances: p.concernees.map((e) => {
      const credit = p.resultat.credits.find((c) => c.echeanceId === e.id)!;
      return {
        echeanceId: e.id, designation: e.contratRecurrentLigne.designation, periodeDebut: jour(e.periodeDebut), debut: jour(e.debut), fin: jour(e.fin),
        montantHt: e.montantHt, duHt: credit.duHt, creditBrutHt: credit.creditBrutHt, crediteHt: credit.crediteHt,
      };
    }),
    avoirsAnterieurs: p.facture.avoirs.map((a) => ({ id: a.id, numero: a.numero, dateEmission: jour(a.dateEmission), totalHt: a.totalHt, totalTva: a.totalTva, totalTtc: a.totalTtc })),
    avoirsDesignes: p.designes,
    lignes: p.resultat.lignes.map(({ echeanceId: _e, ...l }) => l),
    ventilationTva: p.resultat.ventilationTva, totalHt: p.resultat.totalHt, totalTva: p.resultat.totalTva, totalTtc: p.resultat.totalTtc,
    taux: p.resultat.taux, sansAvoir: p.resultat.sansAvoir,
    resteDuAvant: resteDuAvant.toNumber(), resteDuApres: resteDuAvant.minus(p.resultat.totalTtc).toNumber(),
  };
}

export function enregistrerRoutesAvoirResiliation(app: Express): void {
  app.get('/api/factures/:id/avoir-resiliation', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      // Avoirs désignés : identifiants séparés par des virgules ; un paramètre répété ou mal formé répond 400.
      const brut = req.query.designes;
      const designes = brut === undefined || brut === '' ? [] : typeof brut === 'string' ? brut.split(',') : 'invalide';
      const corps = await transactionVerifiee(async (tx) => corpsApercu(tx, await preparer(tx, paramId(req), req.user?.role, designes, false)));
      return res.json(decimalToNumber(corps));
    } catch (error) {
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      if (error instanceof AvoirResiliationIncalculable) return res.status(409).json({ error: error.message });
      return res.status(500).json({ error: 'Aperçu de l’avoir impossible.' });
    }
  });

  app.post('/api/factures/:id/avoir-resiliation', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const presente = body.cleEnvoi !== undefined && body.cleEnvoi !== null;
    const cleEnvoi = presente ? cleEnvoiValide(body.cleEnvoi) : null;
    if (presente && !cleEnvoi) return res.status(400).json({ error: 'Clé d’envoi de l’avoir invalide : rouvrez le formulaire.' });
    // Total TTC lu dans l'aperçu (facultatif) : un montant changé entre l'aperçu et l'émission est refusé (409), comme le total
    // HT attendu de la création d'une facture d'échéance.
    const attendu = body.totalTtcAttendu;
    if (attendu !== undefined && attendu !== null && (typeof attendu !== 'number' || !Number.isFinite(attendu) || attendu < 0)) return res.status(400).json({ error: REFUS_TOTAL_ATTENDU });
    const factureId = paramId(req);
    const auteur = { id: req.user!.id, role: req.user!.role };
    // Rejeu, sous le verrou et dans le périmètre (lus par l'appelant), avant tout autre contrôle.
    const rejeu = async (db: Prisma.TransactionClient | typeof prisma) => {
      if (!cleEnvoi) return null;
      const avoir = await db.facture.findUnique({ where: { cleEnvoi }, include: { ...factureInclude, echeancesCreditees: { select: { id: true } } } });
      if (avoir) {
        if (avoir.type !== 'AVOIR' || avoir.factureOrigineId !== factureId || avoir.createdById !== auteur.id || !avoir.echeancesCreditees.length) return { refus: true as const };
        const { echeancesCreditees, ...piece } = avoir;
        return { corps: { avoir: piece, sansAvoir: false, echeancesCreditees: echeancesCreditees.length, dejaEnregistre: true } };
      }
      const credits = await db.echeanceCreditee.findMany({ where: { cleEnvoi }, select: { avoirId: true, createdById: true, echeanceFacturee: { select: { factureId: true } } } });
      if (!credits.length) return null;
      if (credits.some((c) => c.avoirId !== null || c.createdById !== auteur.id || c.echeanceFacturee.factureId !== factureId)) return { refus: true as const };
      return { corps: { avoir: null, sansAvoir: true, echeancesCreditees: credits.length, dejaEnregistre: true } };
    };
    try {
      const resultat = await transactionEmission(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${factureId} FOR UPDATE`;
        if (!(await tx.facture.findFirst({ where: pieceVisible(factureId, auteur.role), select: { id: true } }))) return refuser(404, 'Facture introuvable.');
        const deja = await rejeu(tx);
        if (deja) return deja;
        const p = await preparer(tx, factureId, auteur.role, body.avoirsDesignes, true);
        if (typeof attendu === 'number' && Math.round(attendu * 100) !== Math.round(p.resultat.totalTtc * 100)) return refuser(409, REFUS_APERCU_PERIME);
        const designes = p.avoirsAnterieurs.filter((a) => p.designes.includes(a.id));
        const periodes = p.concernees.map((e) => ({ debut: jour(e.periodeDebut), fin: jour(e.periodeFin) }));
        let avoir: Prisma.FactureGetPayload<{ include: typeof factureInclude }> | null = null;
        if (!p.resultat.sansAvoir) {
          const lignes = p.resultat.lignes.map(({ echeanceId: _e, ...l }) => ({ ...l, totalTtc: centimesTtcLigne(l.totalHt, l.tauxTva) }));
          avoir = await emettreAvoirPartielChiffre(tx, {
            facture: p.facture, lignes, ventilationTva: p.resultat.ventilationTva, totalHt: p.resultat.totalHt, totalTva: p.resultat.totalTva, totalTtc: p.resultat.totalTtc,
            auteur, cleEnvoi, detailJournal: `Avoir de résiliation de la facture ${p.facture.numero} (part après le ${jourFr(p.borne)}${p.terme ? ', terme de l’engagement' : ''})`,
          });
        }
        for (const credit of p.resultat.credits) {
          const ligneAvoir = credit.ligneAvoir === null || !avoir ? null : avoir.lignes[credit.ligneAvoir];
          await tx.echeanceCreditee.create({ data: {
            echeanceFactureeId: credit.echeanceId, avoirId: ligneAvoir ? avoir!.id : null, avoirLigneId: ligneAvoir?.id ?? null, effetLe: new Date(`${p.effet}T00:00:00.000Z`), borneLe: new Date(`${p.borne}T00:00:00.000Z`),
            montantDuHt: credit.duHt, montantCrediteHt: ligneAvoir ? credit.crediteHt : 0, cleEnvoi, createdById: auteur.id,
          } });
        }
        await tx.journalFacture.create({ data: {
          factureId: p.facture.id, acteurId: auteur.id, action: 'CREDIT_RESILIATION',
          detail: traceAvoirResiliation({ numeroFacture: p.facture.numero, periodes, effet: p.effet, terme: p.terme, numeroAvoir: avoir?.numero ?? null, designes }, p.resultat),
        } });
        return { corps: { avoir, sansAvoir: avoir === null, echeancesCreditees: p.resultat.credits.length }, cree: true };
      });
      if ('refus' in resultat) return res.status(409).json({ error: REFUS_CLE_AVOIR_RESILIATION });
      return res.status('cree' in resultat ? 201 : 200).json(decimalToNumber(resultat.corps));
    } catch (error) {
      if (error instanceof FactureRattachementRefuse) return res.status(error.statut).json({ error: error.message });
      if (error instanceof AvoirResiliationIncalculable) return res.status(409).json({ error: error.message });
      if (error instanceof ValidateurOfficielMuet) return res.status(503).json({ error: error.message });
      if (estTransactionExpiree(error)) return res.status(503).json({ error: REFUS_DELAI_EMISSION });
      if (error instanceof ImputationIncompletError || error instanceof IdentiteEmetteurIncompleteError || error instanceof NumerotationRefusee || error instanceof ControleFactureElectroniqueRefuse) return res.status(409).json({ error: error.message });
      if (error instanceof FactureInvalideError) return res.status(400).json({ error: error.message });
      // Même clé sur deux factures en même temps : la seconde bute sur l'index unique de la clé, puis relit la demande.
      const cible = (error as { code?: string; meta?: { target?: unknown } }).code === 'P2002' ? String((error as { meta?: { target?: unknown } }).meta?.target ?? '') : '';
      if (cleEnvoi && cible.includes('cleEnvoi')) {
        const deja = await rejeu(prisma).catch(() => null);
        if (deja && 'refus' in deja) return res.status(409).json({ error: REFUS_CLE_AVOIR_RESILIATION });
        if (deja) return res.status(200).json(decimalToNumber(deja.corps));
      }
      return res.status(500).json({ error: 'Création de l’avoir de résiliation impossible.' });
    }
  });
}
