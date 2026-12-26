import type { Express, Response } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents, requireGestionFactures } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { FUSEAU_HORAIRE_PAR_DEFAUT, dateEmissionEstFuture, dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { FactureInvalideError, PLAFOND_MONTANT, centimesTtcLigne, decimalToNumber, totauxPiece } from '../../commun/montants';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { estTauxTvaFrancais, REFUS_TAUX_TVA } from '../../commun/tva';
import { FactureRattachementRefuse, factureInclude, formatMontantFacture, ventilationTvaDerivee } from '../factures/metier';
import { facturesVisibles } from '../factures/droits';
import { uniteLigneEcheance } from '../factures/lignesTva';
import { STATUT_ABANDONNEE } from '../factures/abandon';
import { aujourdhuiSociete, verrouillerContratRecurrent } from './metier';
import { EcheancierHorsLimites } from './echeancier';
import { centimesDe, jourFr, sousLigneEcheance } from './facturationCalcul';
import { alertesMentionsEtDebits } from './facturation';
import { natureLigneFacture } from './locationMateriel';
import {
  type EngagementRestant, EngagementRestantRefuse, calculerEngagementRestant, designationLigneEngagementRestant, mentionEngagementRestant,
  traceEngagementRestant,
} from './engagementRestantCalcul';

// Facture de l'engagement restant d'une résiliation notée avec la facturation jusqu'au terme (lot K-3a-3a ; issue #995 ;
// calcul : engagementRestantCalcul.ts). Routes, sous les gardes de la facture d'échéance (administration et assistante
// technique, en session ; périmètre de la pièce : son créateur, factures/droits.ts) :
// - aperçu (GET …/engagement-restant/apercu-facture) : la facture que créerait la route suivante, sans rien écrire ;
// - création du brouillon (POST …/engagement-restant/facture), sous le verrou du contrat : à partir de la date d'effet (jour
//   civil de la société), datée au plus tôt de ce jour, jamais future ; total HT de l'aperçu exigé ; une seule facture vivante
//   par contrat (index en base) ; rien à facturer : aucune facture. La facturation automatique (K-2) ne la crée pas (N6).
// Facture : origine CONTRAT_RECURRENT, sans échéance, marquée `engagementRestant`, avec sa mention de résiliation (§ 7 de
// l'avis) ; période du premier jour non facturé au terme ; date de la prestation : la date d'effet (RC-4, contrainte de la base
// adaptée pour cette seule pièce) ; une ligne par ligne du contrat à facturer, quantité 1, au net, nature, unité « période » et
// taux de la ligne du contrat (fait générateur à la date d'effet, N-5) ; registre EngagementRestantFacture (base, remise, brut).
// L'émission recalcule l'engagement et le compare au registre (controlerEngagementRestantEmission, appelée par
// controlerEtFigerEcheance) ; le brouillon ne modifie que sa date, son échéance de paiement, la référence et la catégorie.

export const REFUS_SANS_JUSQU_AU_TERME = 'Aucune résiliation n’est notée sur ce contrat avec la facturation de l’engagement restant jusqu’au terme.';
export const REFUS_ENGAGEMENT_DEJA_FACTURE = 'L’engagement restant de ce contrat a déjà une facture (brouillon ou émise).';
export const REFUS_RIEN_A_FACTURER = 'Il ne reste rien à facturer jusqu’au terme : aucune facture n’est créée. Le contrat se clôt sans elle.';
export const refusAvantEffet = (effet: string) => `La facture de l’engagement restant se crée à partir du ${jourFr(effet)}, date d’effet de la résiliation.`;
export const refusDateAvantEffet = (effet: string) => `La facture de l’engagement restant est datée au plus tôt du ${jourFr(effet)}, date d’effet de la résiliation.`;
export const REFUS_PERIODE_ENGAGEMENT = 'La période couverte et la date de la prestation de la facture de l’engagement restant suivent la résiliation : elles ne se modifient pas.';
const REFUS_DATES = 'Les dates doivent être valides au format JJ-MM-AAAA.';
const REFUS_ECHEANCE_AVANT_EMISSION = 'L’échéance de paiement ne peut pas précéder la date de la facture.';
const REFUS_EMISSION_FUTURE = 'La date d’émission ne peut pas être future.';
const refusEngagementChange = (detail: string) => `L’engagement restant a changé depuis la création de ce brouillon (${detail}) : la facture n’est pas émise. Abandonnez ce brouillon, puis créez-en un nouveau.`;

const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
const refuser = (statut: number, message: string): never => { throw new FactureRattachementRefuse(statut, message); };
const lireJour = (valeur: unknown): string | null => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const VIVANTE: Prisma.FactureWhereInput = { engagementRestant: true, type: 'FACTURE', statut: { notIn: ['ANNULEE', STATUT_ABANDONNEE] } };

// Contrat, échéances figées et engagement calculé, dans l'ordre des refus : contrat introuvable (404) ; annulé (409) ; client
// inactif (404, N17) ; sans le choix (409) ; échéancier hors limites (422) ; refus du calcul (409 : concordance, brouillon après
// la date d'effet, période de l'effet non facturée). Prix gelé : aucune augmentation n'est posée (RC-2).
async function lireEngagement(tx: Prisma.TransactionClient, contratId: string, moment: 'creation' | 'emission' | 'lecture') {
  const contrat = await tx.contratRecurrent.findUnique({
    where: { id: contratId },
    include: { lignes: { orderBy: { ordre: 'asc' } }, client: { select: { id: true, raisonSociale: true, actif: true } } },
  });
  if (!contrat) return refuser(404, 'Contrat récurrent introuvable.');
  if (contrat.statut === 'ANNULE') return refuser(409, 'Un contrat récurrent annulé ne se facture pas.');
  if (!contrat.client.actif) return refuser(404, 'Client introuvable.');
  if (!contrat.resiliationEffetLe || !contrat.resiliationDemandeLe || !contrat.resiliationJusquAuTerme || !contrat.resiliationTermeLe) return refuser(409, REFUS_SANS_JUSQU_AU_TERME);
  const effet = jour(contrat.resiliationEffetLe);
  const terme = jour(contrat.resiliationTermeLe);
  const aujourdhui = await aujourdhuiSociete(tx);
  const lues = await tx.echeanceFacturee.findMany({
    where: { contratRecurrentId: contrat.id, annulee: false },
    include: { contratRecurrentLigne: { select: { designation: true } }, facture: { select: { statut: true } } },
  });
  const figees = lues.map((e) => ({
    contratRecurrentLigneId: e.contratRecurrentLigneId, designation: e.contratRecurrentLigne.designation, periodeDebut: jour(e.periodeDebut),
    debut: jour(e.debut), fin: jour(e.fin), montantHt: e.montantHt, montantBaseHt: e.montantBaseHt, remiseHt: e.remiseHt, regularisation: e.regularisation,
    statutFacture: e.facture.statut,
  }));
  let calcul: EngagementRestant;
  try {
    calcul = calculerEngagementRestant({ contrat, lignes: contrat.lignes, effet, terme, aujourdhui, figees, moment });
  } catch (error) {
    if (error instanceof EcheancierHorsLimites) return refuser(422, error.message);
    if (error instanceof EngagementRestantRefuse) return refuser(error.statut, error.message);
    throw error;
  }
  return { contrat, effet, terme, demande: jour(contrat.resiliationDemandeLe), aujourdhui, calcul };
}
type Lecture = Awaited<ReturnType<typeof lireEngagement>>;

// Lignes de la facture : une par ligne à facturer, quantité 1, prix unitaire et total HT égaux au net ; sous-ligne de remise et
// de quantité (RC-3), comme la facture d'échéance ; nature PRESTATION pour une location de matériel en propre (lot K-6c).
function preparerFacture(lecture: Lecture) {
  const parId = new Map(lecture.contrat.lignes.map((l) => [l.id, l]));
  const lignes = lecture.calcul.lignes.filter((l) => l.aFacturer).map((calcul, ordre) => {
    const contrat = parId.get(calcul.ligneId)!;
    return {
      calcul, contrat,
      facture: {
        ordre, designation: designationLigneEngagementRestant({ designation: contrat.designation, quantite: contrat.quantite, unite: contrat.unite }, calcul.debut, calcul.fin, lecture.effet),
        nature: natureLigneFacture(contrat.nature, lecture.contrat.locationMateriel), quantite: 1, prixUnitaireHt: calcul.montantHt, tauxTva: calcul.tauxTva,
        totalHt: calcul.montantHt, totalTtc: centimesTtcLigne(calcul.montantHt, calcul.tauxTva), unite: uniteLigneEcheance(contrat),
      },
      sousLigne: sousLigneEcheance({ quantite: contrat.quantite, prixUnitaireHt: contrat.prixUnitaireHt, periodePrix: contrat.periodePrix, montantBaseHt: calcul.montantBaseHt, remiseHt: calcul.remiseHt, montantHt: calcul.montantHt }),
    };
  });
  const lignesFacture = lignes.map((l) => l.facture);
  return { lignes, lignesFacture, ventilationTva: ventilationTvaDerivee(lignesFacture), ...totauxPiece(lignesFacture) };
}

// Facture vivante de l'engagement restant du contrat (au plus une), dans le périmètre du lecteur : identifiant, numéro et statut ;
// hors de lui, identifiant et numéro nuls, statut réduit (même règle que les factures d'une période, facturation.ts).
async function factureVivante(tx: Prisma.TransactionClient, contratId: string, role: string | undefined) {
  const vivante = await tx.facture.findFirst({ where: { contratRecurrentId: contratId, ...VIVANTE }, select: { id: true, numero: true, statut: true } });
  if (!vivante) return null;
  const visible = (await tx.facture.count({ where: { AND: [{ id: vivante.id }, facturesVisibles(role)] } })) > 0;
  return visible ? vivante : { id: null, numero: null, statut: vivante.statut === 'BROUILLON' ? 'BROUILLON' : 'EMISE' };
}

// État de l'engagement restant pour l'échéancier enrichi (GET …/echeancier) : terme et facture vivante ; null sans le choix.
export async function etatEngagementRestant(tx: Prisma.TransactionClient, contrat: { id: string; resiliationJusquAuTerme?: boolean | null; resiliationTermeLe?: Date | string | null }, role: string | undefined) {
  if (!contrat.resiliationJusquAuTerme || !contrat.resiliationTermeLe) return null;
  return { terme: jour(contrat.resiliationTermeLe), facture: await factureVivante(tx, contrat.id, role) };
}

// --- Gardes du registre, sous le verrou du contrat pris par l'appelant ---

// Une facture de l'engagement restant existe (brouillon compris, annulée comprise, abandonnée non) : la résiliation ne s'annule
// plus, aucune ligne ne s'ajoute (même garde en base). Rend la plus ancienne, pour le texte du refus.
export async function factureEngagementRestantExistante(tx: Prisma.TransactionClient, contratId: string) {
  return tx.facture.findFirst({
    where: { contratRecurrentId: contratId, engagementRestant: true, type: 'FACTURE', statut: { not: STATUT_ABANDONNEE } },
    orderBy: { createdAt: 'asc' }, select: { id: true, numero: true },
  });
}

// Clôture d'un contrat résilié avec la facturation jusqu'au terme : refusée tant qu'un brouillon de la facture de l'engagement
// restant est en cours, ou que l'engagement restant non nul n'a jamais eu de facture émise. Une facture émise puis annulée par
// son avoir total suffit (N-4 de l'avis, option recommandée : l'avoir documente la renonciation ; choix par défaut, à confirmer).
export async function refusClotureEngagementRestant(tx: Prisma.TransactionClient, contrat: { id: string; resiliationJusquAuTerme: boolean }): Promise<string | null> {
  if (!contrat.resiliationJusquAuTerme) return null;
  const factures = await tx.facture.findMany({ where: { contratRecurrentId: contrat.id, engagementRestant: true, type: 'FACTURE', statut: { not: STATUT_ABANDONNEE } }, select: { statut: true, numero: true } });
  if (factures.some((f) => f.statut === 'BROUILLON')) return 'Le brouillon de la facture de l’engagement restant est en cours : émettez-le ou abandonnez-le avant de clôturer le contrat.';
  if (factures.some((f) => f.numero !== null)) return null;
  try {
    const { calcul } = await lireEngagement(tx, contrat.id, 'lecture');
    if (calcul.totalHt === 0) return null;
    return `L’engagement restant jusqu’au terme (${formatMontantFacture(calcul.totalHt)} HT) n’est pas facturé : créez et émettez sa facture avant de clôturer le contrat.`;
  } catch (error) {
    if (error instanceof FactureRattachementRefuse) return `L’engagement restant jusqu’au terme n’est pas facturé : ${error.message}`;
    throw error;
  }
}

// --- Émission (controlerEtFigerEcheance), sous le verrou de la facture, contrat lu sous verrou partagé ---

// L'engagement recalculé doit être celui du registre, ligne par ligne (début, fin, base, remise, brut) : une ligne close, une
// échéance annulée ou un brouillon abandonné depuis la création le changent. Refus (409) avant le numéro.
export async function controlerEngagementRestantEmission(tx: Prisma.TransactionClient, facture: { id: string; contratRecurrentId: string }): Promise<void> {
  const lecture = await lireEngagement(tx, facture.contratRecurrentId, 'emission');
  const registre = await tx.engagementRestantFacture.findMany({ where: { factureId: facture.id }, include: { contratRecurrentLigne: { select: { designation: true } } } });
  const calculees = new Map(lecture.calcul.lignes.map((l) => [l.ligneId, l]));
  for (const r of registre) {
    const c = calculees.get(r.contratRecurrentLigneId);
    const concorde = c !== undefined && c.debut === jour(r.debut) && c.fin === jour(r.fin)
      && centimesDe(c.montantBaseHt) === centimesDe(r.montantBaseHt) && centimesDe(c.remiseHt) === centimesDe(r.remiseHt)
      && centimesDe(c.montantBrutHt) === centimesDe(r.montantBrutHt);
    if (!concorde) return refuser(409, refusEngagementChange(`ligne « ${r.contratRecurrentLigne.designation} »`));
    calculees.delete(r.contratRecurrentLigneId);
  }
  const nouvelle = [...calculees.values()][0];
  if (nouvelle) return refuser(409, refusEngagementChange(`ligne « ${nouvelle.designation} »`));
}

// --- Brouillon (PATCH /api/factures/:id/brouillon, factures/routesBrouillon.ts) ---

// Date de la facture au plus tôt la date d'effet, jamais future ; échéance de paiement pas avant elle (N-7 de l'avis : elle se
// corrige sur le brouillon). La période et la date de la prestation ne changent pas.
export async function controlerDatesBrouillonEngagementRestant(
  tx: Prisma.TransactionClient, facture: { contratRecurrentId: string | null }, champs: string[], apres: { dateEmission: string | null; dateEcheance: string | null },
): Promise<void> {
  if (champs.some((c) => ['periodeDebut', 'periodeFin', 'datePrestation'].includes(c))) return refuser(400, REFUS_PERIODE_ENGAGEMENT);
  if (!apres.dateEmission || !apres.dateEcheance) return refuser(400, 'La date de la facture et l’échéance de paiement de la facture de l’engagement restant sont obligatoires.');
  const contrat = facture.contratRecurrentId ? await tx.contratRecurrent.findUnique({ where: { id: facture.contratRecurrentId }, select: { resiliationEffetLe: true } }) : null;
  if (!contrat?.resiliationEffetLe) return refuser(409, REFUS_SANS_JUSQU_AU_TERME);
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
  if (dateEmissionEstFuture(apres.dateEmission, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)) return refuser(400, REFUS_EMISSION_FUTURE);
  const effet = jour(contrat.resiliationEffetLe);
  if (apres.dateEmission < effet) return refuser(400, refusDateAvantEffet(effet));
  if (apres.dateEcheance < apres.dateEmission) return refuser(400, REFUS_ECHEANCE_AVANT_EMISSION);
}

// --- Routes ---

const repondreRefus = (res: Response, error: unknown): boolean => {
  if (error instanceof FactureRattachementRefuse) { res.status(error.statut).json({ error: error.message }); return true; }
  if (error instanceof FactureInvalideError) { res.status(400).json({ error: error.message }); return true; }
  return false;
};

export function enregistrerRoutesEngagementRestant(app: Express): void {
  // Aperçu : lignes, totaux, mentions préremplies, facture vivante (dans le périmètre du lecteur) et alertes ; les refus du
  // calcul répondent comme à la création (409 ou 422).
  app.get('/api/contrats-recurrents/:id/engagement-restant/apercu-facture', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const apercu = await transactionVerifiee(async (tx) => {
        const lecture = await lireEngagement(tx, paramId(req), 'lecture');
        const prepare = preparerFacture(lecture);
        const facture = await factureVivante(tx, lecture.contrat.id, req.user?.role);
        const alertes: { code: string; message: string }[] = [];
        if (facture) alertes.push({ code: 'DEJA_FACTUREE', message: REFUS_ENGAGEMENT_DEJA_FACTURE });
        if (lecture.aujourdhui < lecture.effet) alertes.push({ code: 'DATE_EFFET_FUTURE', message: refusAvantEffet(lecture.effet) });
        if (!prepare.lignes.length) alertes.push({ code: 'RIEN_A_FACTURER', message: REFUS_RIEN_A_FACTURER });
        return {
          aujourdhui: lecture.aujourdhui, effet: lecture.effet, terme: lecture.terme, dateAuPlusTot: lecture.effet,
          contrat: { id: lecture.contrat.id, libelle: lecture.contrat.libelle, type: lecture.contrat.type, client: { id: lecture.contrat.client.id, raisonSociale: lecture.contrat.client.raisonSociale } },
          facture,
          lignes: lecture.calcul.lignes.map((l) => {
            const prete = prepare.lignes.find((p) => p.calcul.ligneId === l.ligneId);
            return {
              ligneId: l.ligneId, designationContrat: l.designation, designation: prete?.facture.designation ?? null, debut: l.debut, fin: l.fin,
              montantBaseHt: l.montantBaseHt, remiseHt: l.remiseHt, montantBrutHt: l.montantBrutHt, montantHt: l.montantHt, tauxTva: l.tauxTva,
              totalTtc: prete?.facture.totalTtc ?? 0, aFacturer: l.aFacturer, sousLigne: prete?.sousLigne ?? null,
              parts: l.parts,
            };
          }),
          totalHt: prepare.totalHt, totalTva: prepare.totalTva, totalTtc: prepare.totalTtc, ventilationTva: prepare.ventilationTva,
          mentions: { periodeDebut: lecture.calcul.periodeDebut, periodeFin: lecture.calcul.periodeFin, datePrestation: lecture.effet },
          mentionResiliation: mentionEngagementRestant(lecture.contrat, lecture.demande, lecture.effet, lecture.terme),
          alertes: [...alertes, ...await alertesMentionsEtDebits(tx)],
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json(decimalToNumber(apercu));
    } catch (error) {
      if (repondreRefus(res, error)) return;
      return res.status(500).json({ error: 'Aperçu de la facture de l’engagement restant impossible.' });
    }
  });

  // Création du brouillon, contrôles dans l'ordre : dates (400) ; date future (400) ; contrat sous verrou et engagement
  // (lireEngagement) ; avant la date d'effet (409) ; date de la facture avant elle (400) ; facture vivante (409) ; rien à
  // facturer (409) ; total HT changé depuis l'aperçu (409) ; taux, plafonds et désignation (400). Écriture : facture, lignes,
  // ventilation, registre (lignes sans rien à facturer comprises), journal.
  app.post('/api/contrats-recurrents/:id/engagement-restant/facture', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const dateEmission = lireJour(req.body?.dateEmission);
      const dateEcheance = lireJour(req.body?.dateEcheance);
      if (!dateEmission || !dateEcheance) return res.status(400).json({ error: REFUS_DATES });
      if (dateEcheance < dateEmission) return res.status(400).json({ error: REFUS_ECHEANCE_AVANT_EMISSION });
      const totalHtAttendu = nombreDecimalNonNegatif(req.body?.totalHtAttendu, 10, true);
      if (totalHtAttendu === null) return res.status(400).json({ error: 'Le total HT de l’aperçu (totalHtAttendu) est requis : relisez l’aperçu de la facture de l’engagement restant.' });
      const facture = await transactionVerifiee(async (tx) => {
        const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
        if (dateEmissionEstFuture(dateEmission, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)) return refuser(400, REFUS_EMISSION_FUTURE);
        await verrouillerContratRecurrent(tx, paramId(req));
        const lecture = await lireEngagement(tx, paramId(req), 'creation');
        if (lecture.aujourdhui < lecture.effet) return refuser(409, refusAvantEffet(lecture.effet));
        if (dateEmission < lecture.effet) return refuser(400, refusDateAvantEffet(lecture.effet));
        if (await tx.facture.count({ where: { contratRecurrentId: lecture.contrat.id, ...VIVANTE } })) return refuser(409, REFUS_ENGAGEMENT_DEJA_FACTURE);
        const prepare = preparerFacture(lecture);
        if (!prepare.lignes.length) return refuser(409, REFUS_RIEN_A_FACTURER);
        if (centimesDe(prepare.totalHt) !== centimesDe(totalHtAttendu)) {
          return refuser(409, `L’engagement restant a changé depuis l’aperçu (total HT ${formatMontantFacture(prepare.totalHt)} au lieu de ${formatMontantFacture(totalHtAttendu)}) : relisez l’aperçu.`);
        }
        for (const ligne of prepare.lignesFacture) {
          if (!estTauxTvaFrancais(ligne.tauxTva)) throw new FactureInvalideError(REFUS_TAUX_TVA);
          if (ligne.totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de ligne hors des limites acceptées.');
        }
        if (prepare.totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de facture hors des limites acceptées.');
        const { contrat, calcul } = lecture;
        const creee = await tx.facture.create({ data: {
          clientId: contrat.client.id, clientRaisonSociale: contrat.client.raisonSociale, origine: 'CONTRAT_RECURRENT', contratRecurrentId: contrat.id,
          engagementRestant: true, mentionEngagementRestant: mentionEngagementRestant(contrat, lecture.demande, lecture.effet, lecture.terme),
          periodeDebut: enDate(calcul.periodeDebut as string), periodeFin: enDate(calcul.periodeFin as string), datePrestation: enDate(lecture.effet),
          dateEmission: enDate(dateEmission), dateEcheance: enDate(dateEcheance), totalHt: prepare.totalHt, totalTva: prepare.totalTva, totalTtc: prepare.totalTtc,
          createdById: req.user!.id, creeParType: req.user!.role, lignes: { create: prepare.lignesFacture }, ventilationTva: { create: prepare.ventilationTva },
        }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
        const ligneFactureDe = new Map(prepare.lignes.map((l, ordre) => [l.calcul.ligneId, creee.lignes[ordre].id]));
        const parId = new Map(contrat.lignes.map((l) => [l.id, l]));
        await tx.engagementRestantFacture.createMany({ data: calcul.lignes.map((l) => {
          const ligne = parId.get(l.ligneId)!;
          return {
            factureId: creee.id, factureLigneId: ligneFactureDe.get(l.ligneId) ?? null, contratRecurrentId: contrat.id, contratRecurrentLigneId: l.ligneId,
            debut: enDate(l.debut), fin: enDate(l.fin), montantBaseHt: l.montantBaseHt, remiseHt: l.remiseHt, montantBrutHt: l.montantBrutHt, montantHt: l.montantHt,
            quantite: ligne.quantite, unite: ligne.unite, prixUnitaireHt: ligne.prixUnitaireHt, periodePrix: ligne.periodePrix, createdById: req.user!.id,
          };
        }) });
        await tx.journalFacture.create({ data: { factureId: creee.id, acteurId: req.user!.id, action: 'CREATION_BROUILLON', detail: traceEngagementRestant(contrat, calcul) } });
        return tx.facture.findUniqueOrThrow({ where: { id: creee.id }, include: { ...factureInclude, engagementsRestants: { orderBy: { contratRecurrentLigne: { ordre: 'asc' } } } } });
      });
      return res.status(201).json(decimalToNumber(facture));
    } catch (error) {
      if (repondreRefus(res, error)) return;
      // Course entre deux créations : index unique Facture_engagement_restant_unique.
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: REFUS_ENGAGEMENT_DEJA_FACTURE });
      return res.status(500).json({ error: 'Création de la facture de l’engagement restant impossible.' });
    }
  });
}
