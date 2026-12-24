import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { aujourdhuiSociete, texteSansControle, verrouillerContratRecurrent } from './metier';
import { consommateur, nomAuteur } from './reconduction';

// Confirmation au client d'une résiliation à son initiative (lot K-3b-3 ; report de N5 de l'audit de #1000 vers K-3b, issue
// #995). Code de la consommation, art. L215-1-1 : quand le contrat est conclu par voie électronique, ou que le professionnel
// offre de conclure des contrats par cette voie, il confirme au consommateur la réception de sa résiliation et l'informe, sur
// un support durable et dans des délais raisonnables, de la date de fin du contrat et des effets de la résiliation. Iris
// n'envoie rien et ne rédige aucun courrier (R-K3-7) : il note l'envoi fait par la société (date, canal, référence, auteur), en
// ajout seul, avec annulation motivée, comme l'information avant reconduction (K-3b-2), et signale la confirmation manquante.
// Avis de l'expert-comptable du 24-12-2026 sur le cadrage : textes de l'alerte avec la condition de l'article (R-K3b3-1) ;
// la confirmation garde le dernier jour du service qu'elle annonçait et, après une correction de la date d'effet, n'est plus en
// vigueur : l'alerte revient et une nouvelle confirmation se note (R-K3b3-2). Seule la dernière confirmation notée fait foi, même
// quand la date d'effet revient à une date déjà annoncée auparavant (R-1029-1 de l'avis sur la PR #1029). Lien avec la
// résiliation : l'instant de sa saisie, copié (B2 du contrôle du cadrage). Questions posées à Nelson le 24-12-2026, sans réponse à l'écriture du lot (options
// recommandées appliquées, choix par défaut, à confirmer) : confirmation notée pour toute résiliation du client, alerte
// seulement pour un client consommateur ou non-professionnel (régime « Oui », ou client particulier : critère de
// reconduction.ts, B1 du contrôle du cadrage) ; conservation « fin du contrat plus 5 ans » (aucune purge écrite : suppression
// refusée en base). Autres choix par défaut, à confirmer : canal lettre ou courriel (N-K3b3-2 de l'avis), contrat actif ou
// terminé (N-K3b3-4), date d'envoi entre la réception de la résiliation et aujourd'hui, référence facultative, aucune entrée au
// journal du contrat (la table, en ajout seul, est la trace). Mêmes droits que la résiliation (administration et assistante
// technique, en session).

export const CANAUX_CONFIRMATION_RESILIATION = ['LETTRE', 'COURRIEL'] as const;
type CanalConfirmation = typeof CANAUX_CONFIRMATION_RESILIATION[number];

export const REFUS_INTROUVABLE = 'Contrat récurrent introuvable.';
export const REFUS_CONTRAT_ANNULE = 'Un contrat récurrent annulé ne reçoit pas de confirmation de résiliation.';
export const REFUS_AUCUNE_RESILIATION = 'Aucune résiliation n’est notée sur ce contrat.';
export const REFUS_RESILIATION_SOCIETE = 'La confirmation se note pour une résiliation à l’initiative du client ; ce contrat est résilié par la société.';
export const REFUS_DEJA_CONFIRMEE = 'La dernière confirmation notée annonce déjà ce dernier jour du service : annulez-la d’abord si elle a été notée par erreur.';
export const REFUS_CANAL_CONFIRMATION = 'Choisissez le canal de la confirmation : lettre ou courriel.';
export const REFUS_DATE_ENVOI_CONFIRMATION = 'La date d’envoi de la confirmation doit être valide au format JJ-MM-AAAA.';
export const REFUS_REFERENCE_CONFIRMATION = 'La référence de la confirmation compte de 3 à 100 caractères, sans caractère de contrôle (ou laissez-la vide).';
export const REFUS_MOTIF_ANNULATION_CONFIRMATION = 'Indiquez le motif de l’annulation de la confirmation (3 à 500 caractères, sans caractère de contrôle).';
export const REFUS_CONFIRMATION_INTROUVABLE = 'Confirmation introuvable.';
export const REFUS_CONFIRMATION_DEJA_ANNULEE = 'Cette confirmation est déjà annulée.';

class Refus extends Error {
  statut: number;
  constructor(statut: number, message: string) { super(message); this.statut = statut; }
}
const refuser = (statut: number, message: string): never => { throw new Refus(statut, message); };
const jour = (d: Date | string) => dateSeuleEnJourCivil(d);
const jourFr = (j: string) => j.split('-').reverse().join('-');
const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);

const CONTRAT_LU = {
  id: true, libelle: true, statut: true, regimeConsommateur: true, resiliationDemandeLe: true, resiliationInitiative: true, resiliationNature: true,
  resiliationEffetLe: true, resiliationNoteeLe: true, client: { select: { id: true, raisonSociale: true, typeClient: true } },
} as const;
const CONFIRMATION_LUE = {
  id: true, resiliationNoteeLe: true, dateFinAnnoncee: true, dateEnvoi: true, canal: true, reference: true, auteurNom: true, createdAt: true,
  motifAnnulation: true, annuleeLe: true, annuleeParNom: true,
} as const;
type ContratLu = Prisma.ContratRecurrentGetPayload<{ select: typeof CONTRAT_LU }>;
type ConfirmationLue = Prisma.ConfirmationResiliationGetPayload<{ select: typeof CONFIRMATION_LUE }>;

export type ContratPourConfirmation = Pick<ContratLu, 'statut' | 'regimeConsommateur' | 'resiliationDemandeLe' | 'resiliationInitiative'
  | 'resiliationNature' | 'resiliationEffetLe' | 'resiliationNoteeLe'> & { client: { typeClient: string | null } };
export type ConfirmationPourEtat = {
  id: string; resiliationNoteeLe: Date; dateFinAnnoncee: Date | string; dateEnvoi: Date | string; createdAt: Date; motifAnnulation: string | null;
};
export type CodeConfirmation = 'SANS_OBJET' | 'A_CONFIRMER' | 'A_RENOUVELER' | 'CONFIRMEE';

const LIBELLES: Record<CodeConfirmation, string> = {
  SANS_OBJET: 'Sans objet', A_CONFIRMER: 'À confirmer', A_RENOUVELER: 'À confirmer de nouveau (date d’effet corrigée)', CONFIRMEE: 'Confirmation notée',
};

// Textes de l'alerte (R-K3b3-1 de l'avis de l'expert-comptable sur le cadrage : condition de l'article L215-1-1 rappelée ; aucun
// article pour la rétractation), mot pour mot ceux de son avis sur la PR #1029 : N-1029-1 (texte A), N-1029-3 (rétractation),
// R-1029-1 (à confirmer de nouveau).
export function texteAlerteConfirmation(code: CodeConfirmation, nature: string | null, reception: string, fin: string, finAnnoncee: string | null): string | null {
  if (code === 'A_RENOUVELER' && finAnnoncee) {
    return `Date d’effet corrigée : la dernière confirmation notée annonçait le ${jourFr(finAnnoncee)} comme dernier jour du service ; le dernier jour noté est désormais le ${jourFr(fin)}. Informez le client de cette nouvelle date sur un support durable, puis notez la nouvelle confirmation.`;
  }
  if (code !== 'A_CONFIRMER') return null;
  if (nature === 'RETRACTATION') {
    return `Rétractation reçue le ${jourFr(reception)} d’un client consommateur ou non-professionnel, sans confirmation notée. Confirmez-lui la réception de sa rétractation, de préférence sur un support durable ; s’il l’a remplie et transmise sur le site internet de la société, un accusé de réception lui est dû. Notez ensuite la confirmation.`;
  }
  return `Résiliation reçue le ${jourFr(reception)} d’un client consommateur ou non-professionnel, sans confirmation notée. Si le contrat a été conclu par voie électronique, ou si, le jour de la résiliation, la société proposait aux consommateurs de conclure des contrats par voie électronique, confirmez au client la réception de sa résiliation et informez-le, sur un support durable et dans des délais raisonnables, de la date à laquelle le contrat prend fin (dernier jour du service : le ${jourFr(fin)}) et des effets de la résiliation (code de la consommation, art. L215-1-1). Notez ensuite la confirmation.`;
}

// Dernière confirmation notée de la résiliation en cours (non annulée, même instant de saisie de la résiliation), par date
// d'envoi, puis par saisie (R-1029-1) ; null sans confirmation.
function derniereConfirmation<T extends ConfirmationPourEtat>(c: Pick<ContratPourConfirmation, 'resiliationNoteeLe'>, confirmations: T[]): T | null {
  if (!c.resiliationNoteeLe) return null;
  const notee = c.resiliationNoteeLe.getTime();
  const valides = confirmations.filter((x) => !x.motifAnnulation && x.resiliationNoteeLe.getTime() === notee);
  const cle = (x: T) => `${jour(x.dateEnvoi)}|${x.createdAt.toISOString()}|${x.id}`;
  return valides.sort((a, b) => (cle(a) < cle(b) ? -1 : cle(a) > cle(b) ? 1 : 0)).pop() ?? null;
}

// État de la confirmation de la résiliation notée (R-1029-1 : seule la dernière confirmation notée fait foi) : sans objet (aucune
// résiliation, résiliation de la société, contrat annulé) ; confirmée (la dernière confirmation de cette résiliation annonce le
// dernier jour noté) ; à confirmer de nouveau (elle en annonce un autre : la date d'effet a été corrigée depuis) ; à confirmer
// (aucune confirmation). Alerte : client consommateur ou non-professionnel.
export function etatConfirmation(c: ContratPourConfirmation, confirmations: ConfirmationPourEtat[]) {
  const sansObjet = { code: 'SANS_OBJET' as CodeConfirmation, libelle: LIBELLES.SANS_OBJET, alerte: null as string | null, dateFin: null as string | null };
  if (c.statut === 'ANNULE' || !c.resiliationEffetLe || !c.resiliationNoteeLe || !c.resiliationDemandeLe || c.resiliationInitiative !== 'CLIENT') return sansObjet;
  const fin = jour(c.resiliationEffetLe);
  const derniere = derniereConfirmation(c, confirmations);
  const annoncee = derniere ? jour(derniere.dateFinAnnoncee) : null;
  const code: CodeConfirmation = !annoncee ? 'A_CONFIRMER' : annoncee === fin ? 'CONFIRMEE' : 'A_RENOUVELER';
  const alerte = consommateur(c) ? texteAlerteConfirmation(code, c.resiliationNature, jour(c.resiliationDemandeLe), fin, annoncee) : null;
  return { code, libelle: LIBELLES[code], alerte, dateFin: fin };
}

// Portée d'une confirmation notée, au regard de la résiliation notée aujourd'hui et de la dernière confirmation (R-1029-1).
function portee(x: ConfirmationLue, c: Pick<ContratLu, 'resiliationNoteeLe' | 'resiliationEffetLe'>, derniereId: string | null): string {
  if (x.motifAnnulation) return 'Annulée';
  if (!c.resiliationNoteeLe || x.resiliationNoteeLe.getTime() !== c.resiliationNoteeLe.getTime()) return 'Résiliation annulée ou notée de nouveau depuis';
  if (x.id !== derniereId) return 'Remplacée par une confirmation plus récente';
  if (!c.resiliationEffetLe || jour(x.dateFinAnnoncee) !== jour(c.resiliationEffetLe)) return 'Plus en vigueur : date d’effet corrigée depuis';
  return 'En vigueur';
}

// Forme exposée : dates en AAAA-MM-JJ ; ni l'identifiant de l'auteur ni celui de l'auteur de l'annulation.
function exposer(x: ConfirmationLue, c: Pick<ContratLu, 'resiliationNoteeLe' | 'resiliationEffetLe'>, derniereId: string | null) {
  return {
    id: x.id, dateFinAnnoncee: jour(x.dateFinAnnoncee), dateEnvoi: jour(x.dateEnvoi), canal: x.canal, reference: x.reference, auteurNom: x.auteurNom,
    createdAt: x.createdAt, portee: portee(x, c, derniereId),
    annulation: x.motifAnnulation ? { motif: x.motifAnnulation, le: x.annuleeLe, parNom: x.annuleeParNom } : null,
  };
}

export function enregistrerRoutesConfirmationResiliation(app: Express): void {
  // Résiliations à confirmer, tous contrats : résiliation du client notée sur un contrat actif ou terminé, client consommateur ou
  // non-professionnel, sans confirmation en vigueur. Déclarée avant les routes /:id.
  app.get('/api/contrats-recurrents/resiliations-a-confirmer', requireAuth, requireGestionContratsRecurrents, async (_req, res) => {
    try {
      const alertes = await transactionVerifiee(async (tx) => {
        const contrats = await tx.contratRecurrent.findMany({
          where: {
            statut: { in: ['ACTIF', 'TERMINE'] }, resiliationInitiative: 'CLIENT', resiliationEffetLe: { not: null },
            OR: [{ regimeConsommateur: true }, { client: { typeClient: 'PARTICULIER' } }],
          },
          select: { ...CONTRAT_LU, confirmationsResiliation: { select: CONFIRMATION_LUE } },
          orderBy: [{ resiliationDemandeLe: 'asc' }, { id: 'asc' }],
        });
        const liste: unknown[] = [];
        for (const { confirmationsResiliation, ...contrat } of contrats) {
          const etat = etatConfirmation(contrat, confirmationsResiliation);
          if (!etat.alerte) continue;
          liste.push({
            contratId: contrat.id, libelle: contrat.libelle, client: { id: contrat.client.id, raisonSociale: contrat.client.raisonSociale },
            dateReception: jour(contrat.resiliationDemandeLe!), dateFin: etat.dateFin, statut: etat.code, libelleStatut: etat.libelle, message: etat.alerte,
          });
        }
        return liste;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json({ alertes });
    } catch {
      return res.status(500).json({ error: 'Lecture des résiliations à confirmer impossible.' });
    }
  });

  // État de la confirmation de la résiliation d'un contrat et confirmations notées (annulées comprises, la plus récente d'abord).
  app.get('/api/contrats-recurrents/:id/resiliation/confirmations', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const lu = await transactionVerifiee(async (tx) => {
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: CONTRAT_LU });
        if (!contrat) return refuser(404, REFUS_INTROUVABLE);
        const confirmations = await tx.confirmationResiliation.findMany({
          where: { contratRecurrentId: contrat.id }, select: CONFIRMATION_LUE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        const derniereId = derniereConfirmation(contrat, confirmations)?.id ?? null;
        return {
          aujourdhui: await aujourdhuiSociete(tx), etat: etatConfirmation(contrat, confirmations),
          confirmations: confirmations.map((x) => exposer(x, contrat, derniereId)),
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      return res.json(lu);
    } catch (error) {
      if (error instanceof Refus) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Lecture des confirmations de la résiliation impossible.' });
    }
  });

  // Confirmation notée : { dateEnvoi (JJ-MM-AAAA ou AAAA-MM-JJ), canal, reference? }. Elle copie l'instant de saisie de la
  // résiliation et son dernier jour du service. Refus : saisie invalide ou date hors bornes (400), contrat introuvable (404),
  // contrat annulé, aucune résiliation, résiliation de la société, dernière confirmation qui annonce déjà le dernier jour noté
  // (409 ; sous le verrou du contrat).
  app.post('/api/contrats-recurrents/:id/resiliation/confirmations', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    const corps = (req.body ?? {}) as Record<string, unknown>;
    const canal = typeof corps.canal === 'string' && (CANAUX_CONFIRMATION_RESILIATION as readonly string[]).includes(corps.canal) ? corps.canal as CanalConfirmation : null;
    if (!canal) return res.status(400).json({ error: REFUS_CANAL_CONFIRMATION });
    const dateEnvoi = dateIsoStricte(corps.dateEnvoi)?.slice(0, 10);
    if (!dateEnvoi) return res.status(400).json({ error: REFUS_DATE_ENVOI_CONFIRMATION });
    let reference: string | null = null;
    if (corps.reference !== undefined && corps.reference !== null && corps.reference !== '') {
      reference = texteSansControle(corps.reference, 3, 100);
      if (!reference) return res.status(400).json({ error: REFUS_REFERENCE_CONFIRMATION });
    }
    try {
      const cree = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: CONTRAT_LU });
        if (!contrat) return refuser(404, REFUS_INTROUVABLE);
        if (contrat.statut === 'ANNULE') return refuser(409, REFUS_CONTRAT_ANNULE);
        if (!contrat.resiliationEffetLe || !contrat.resiliationNoteeLe || !contrat.resiliationDemandeLe) return refuser(409, REFUS_AUCUNE_RESILIATION);
        if (contrat.resiliationInitiative !== 'CLIENT') return refuser(409, REFUS_RESILIATION_SOCIETE);
        const reception = jour(contrat.resiliationDemandeLe);
        if (dateEnvoi < reception) return refuser(400, `La confirmation ne peut pas être datée avant la réception de la résiliation, le ${jourFr(reception)}.`);
        const aujourdhui = await aujourdhuiSociete(tx);
        if (dateEnvoi > aujourdhui) return refuser(400, `La confirmation ne peut pas être datée après aujourd’hui, le ${jourFr(aujourdhui)}.`);
        const fin = jour(contrat.resiliationEffetLe);
        const existantes = await tx.confirmationResiliation.findMany({ where: { contratRecurrentId: contrat.id }, select: CONFIRMATION_LUE });
        if (etatConfirmation(contrat, existantes).code === 'CONFIRMEE') return refuser(409, REFUS_DEJA_CONFIRMEE);
        const confirmation = await tx.confirmationResiliation.create({
          data: {
            contratRecurrentId: contrat.id, resiliationNoteeLe: contrat.resiliationNoteeLe, dateFinAnnoncee: enDate(fin), dateEnvoi: enDate(dateEnvoi),
            canal, reference, auteurId: req.user!.id, auteurNom: await nomAuteur(tx, req.user!),
          },
          select: CONFIRMATION_LUE,
        });
        // Portée au regard de toutes les confirmations, la nouvelle comprise (R-1029-1) : une confirmation envoyée avant la
        // dernière n'est pas la dernière, comme la lecture le dit ensuite.
        return exposer(confirmation, contrat, derniereConfirmation(contrat, [...existantes, confirmation])?.id ?? null);
      });
      return res.status(201).json(cree);
    } catch (error) {
      if (error instanceof Refus) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Enregistrement de la confirmation de la résiliation impossible.' });
    }
  });

  // Annulation motivée d'une confirmation notée par erreur : { motif } ; elle reste, marquée annulée, avec son motif. Contrat
  // actif ou terminé, comme la saisie.
  app.post('/api/contrats-recurrents/:id/resiliation/confirmations/:confirmationId/annulation', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    const motif = texteSansControle((req.body ?? {}).motif, 3, 500);
    if (!motif) return res.status(400).json({ error: REFUS_MOTIF_ANNULATION_CONFIRMATION });
    const confirmationId = String(req.params.confirmationId);
    try {
      const annulee = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: CONTRAT_LU });
        if (!contrat) return refuser(404, REFUS_INTROUVABLE);
        if (contrat.statut === 'ANNULE') return refuser(409, REFUS_CONTRAT_ANNULE);
        await tx.$queryRaw`SELECT 1 FROM "ConfirmationResiliation" WHERE "id" = ${confirmationId} AND "contratRecurrentId" = ${contrat.id} FOR UPDATE`;
        const existante = await tx.confirmationResiliation.findFirst({ where: { id: confirmationId, contratRecurrentId: contrat.id }, select: { id: true, motifAnnulation: true } });
        if (!existante) return refuser(404, REFUS_CONFIRMATION_INTROUVABLE);
        if (existante.motifAnnulation) return refuser(409, REFUS_CONFIRMATION_DEJA_ANNULEE);
        const maj = await tx.confirmationResiliation.update({
          where: { id: existante.id },
          data: { motifAnnulation: motif, annuleeLe: new Date(), annuleeParId: req.user!.id, annuleeParNom: await nomAuteur(tx, req.user!) },
          select: CONFIRMATION_LUE,
        });
        return exposer(maj, contrat, null);
      });
      return res.json(annulee);
    } catch (error) {
      if (error instanceof Refus) return res.status(error.statut).json({ error: error.message });
      return res.status(500).json({ error: 'Annulation de la confirmation de la résiliation impossible.' });
    }
  });
}
