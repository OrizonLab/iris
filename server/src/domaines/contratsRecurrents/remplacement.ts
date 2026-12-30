import type { Express } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { decimalToNumber } from '../../commun/montants';
import { type AuthRequest, requireAuth } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { TYPES_CONTRATS_COMMISSIONNES } from '../commissions/contrats';
import { motifContratValide } from '../contrats/metier';
import { verrouillerArretesPartage } from '../utilisateurs/finContrat';
import { CONTRAT_RECURRENT_INCLUDE, journaliserContratRecurrent, verrouillerContratRecurrent } from './metier';

// ---------------------------------------------------------------------------
// Contrat remplacé (lot (i), sous-lot I-4b-2b ; réponse de Nelson du 30-12-2026 à R-I4-4, « Le nouveau désigne l'ancien », #1080,
// commentaire 8213041674 ; réserve R-I4-4 de l'avis de l'expert-comptable sur le cadrage d'I-4). Un contrat annulé puis recréé
// pour changer une donnée figée ne doit pas être commissionné deux fois : le nouveau contrat désigne celui qu'il remplace, et seule
// la différence positive de commission est versée (commissions/contrats.ts, T27 a). Choix par défaut, à confirmer :
// - PATCH /api/contrats-recurrents/:id/remplacement { remplaceContratId (null pour retirer), motif } : comptes qui gèrent les
//   contrats récurrents, en session seulement (une clé d'intégration reçoit 401 de requireAuth ; le refus 403 ci-dessous n'est
//   qu'une défense en profondeur, comme pour le commercial du contrat), motif obligatoire, journal du contrat
//   (REMPLACEMENT), sous le verrou partagé des arrêtés (un arrêté en cours attend).
// - Le contrat qui désigne : abonnement ou location financée, actif, avec un commercial, et pas encore compté à un arrêté (sinon
//   sa commission est figée). La désignation se retire aux mêmes conditions, sauf le commercial. Un contrat terminé ou annulé ne
//   se modifie plus (déclencheur contrat_recurrent_fige) : l'annulation d'un contrat pas encore compté retire d'office sa
//   désignation (retirerRemplacementAvantAnnulation), pour que le contrat remplacé redevienne désignable.
// - Le contrat désigné : annulé, compté à un arrêté avec un montant, pour le même commercial (la différence se calcule entre deux
//   commissions du même commercial), remplacé par aucun autre contrat. Aucune condition sur le client, le type ou la date de
//   signature : l'annulation sert justement à changer ces données.
// - Le commercial d'un contrat qui en désigne un autre ne se change plus (commercial.ts) : retirer d'abord la désignation.
// - La fiche (routes.ts) rend la désignation et les contrats désignables, sans montant.
// ---------------------------------------------------------------------------

export const REFUS_CLE_REMPLACEMENT = 'Une clé d’intégration ne désigne pas le contrat remplacé : il se désigne en session.';
export const REFUS_REMPLACEMENT_INVALIDE = 'Contrat remplacé invalide.';
export const REFUS_REMPLACEMENT_TYPE = 'Seuls un abonnement ou une location financée désignent le contrat qu’ils remplacent : les commissions sur contrat ne valent que pour eux.';
export const REFUS_REMPLACEMENT_STATUT = 'Un contrat récurrent terminé ou annulé ne se modifie plus : le contrat qu’il remplace ne se désigne ni ne se retire.';
export const REFUS_REMPLACEMENT_SANS_COMMERCIAL = 'Choisissez d’abord le commercial de ce contrat : le contrat remplacé doit avoir été compté pour le même commercial.';
export const REFUS_REMPLACEMENT_FIGE = 'La commission de ce contrat est déjà comptée et figée à un arrêté : le contrat qu’il remplace ne se désigne plus. Une erreur se corrige par une régularisation motivée.';
export const REFUS_REMPLACEMENT_INCHANGE = 'Ce contrat désigne déjà ce contrat remplacé.';
export const REFUS_REMPLACEMENT_AUCUN = 'Ce contrat ne désigne aucun contrat remplacé.';
export const REFUS_REMPLACEMENT_CIBLE = 'Le contrat remplacé doit être un contrat annulé, compté à un arrêté pour le même commercial, et remplacé par aucun autre contrat.';
const MOTIF_OBLIGATOIRE = 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.';
const REFUS_INTROUVABLE = 'Contrat récurrent introuvable.';

class RefusRemplacement extends Error {
  constructor(readonly statut: number, message: string) { super(message); }
}

type Client = Prisma.TransactionClient | typeof prisma;
// Ligne comptée d'un contrat (au plus une), avec le commercial et le mois de l'arrêté qui l'a figée.
const LIGNE_COMPTEE = { where: { contratCompteId: { not: null } }, select: { releve: { select: { commercialId: true, arrete: { select: { mois: true } } } } } } as const;

// Contrats désignables par un contrat : annulés, comptés pour ce commercial, remplacés par aucun contrat (ni par lui).
async function designables(client: Client, contratId: string, commercialId: string) {
  const lus = await client.contratRecurrent.findMany({
    where: {
      id: { not: contratId }, statut: 'ANNULE', remplacePar: { is: null },
      lignesCommission: { some: { contratCompteId: { not: null }, releve: { commercialId } } },
    },
    select: { id: true, libelle: true, dateSignature: true, client: { select: { raisonSociale: true, nomCommercial: true } }, lignesCommission: LIGNE_COMPTEE },
    orderBy: [{ dateSignature: 'desc' }, { libelle: 'asc' }],
  });
  return lus.map((c) => ({
    id: c.id, libelle: c.libelle, client: c.client.nomCommercial || c.client.raisonSociale,
    jourSignature: c.dateSignature ? c.dateSignature.toISOString().slice(0, 10) : null, mois: c.lignesCommission[0]?.releve.arrete.mois ?? null,
  }));
}

// Lecture de la fiche : contrat remplacé (libellé, mois de l'arrêté qui l'a compté) et contrats désignables quand la désignation est
// possible ; aucun montant (la fiche est lue par des comptes qui ne lisent pas les commissions).
export async function remplacementDeLaFiche(contrat: { id: string; type: string; statut: string; commercialId: string | null; remplaceContratId: string | null }, compte: boolean) {
  if (!(TYPES_CONTRATS_COMMISSIONNES as readonly string[]).includes(contrat.type)) return { remplacement: null, remplacementsPossibles: [] };
  const remplace = contrat.remplaceContratId
    ? await prisma.contratRecurrent.findUnique({ where: { id: contrat.remplaceContratId }, select: { id: true, libelle: true, lignesCommission: LIGNE_COMPTEE } })
    : null;
  const remplacement = remplace ? { id: remplace.id, libelle: remplace.libelle, mois: remplace.lignesCommission[0]?.releve.arrete.mois ?? null } : null;
  const ouverte = contrat.statut === 'ACTIF' && contrat.commercialId !== null && !compte;
  return { remplacement, remplacementsPossibles: ouverte ? await designables(prisma, contrat.id, contrat.commercialId!) : [] };
}

export function enregistrerRouteRemplacementContrat(app: Express): void {
  app.patch('/api/contrats-recurrents/:id/remplacement', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if ((req as ApiRequest).apiKey) return res.status(403).json({ error: REFUS_CLE_REMPLACEMENT });
      const brut = body.remplaceContratId;
      if (!('remplaceContratId' in body) || (brut !== null && (typeof brut !== 'string' || !brut.trim()))) return res.status(400).json({ error: REFUS_REMPLACEMENT_INVALIDE });
      const demande = typeof brut === 'string' ? brut.trim() : null;
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const contrat = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        await verrouillerContratRecurrent(tx, paramId(req));
        const avant = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: { ...CONTRAT_RECURRENT_INCLUDE, remplaceContrat: { select: { id: true, libelle: true } } } });
        if (!avant) throw new RefusRemplacement(404, REFUS_INTROUVABLE);
        if (!(TYPES_CONTRATS_COMMISSIONNES as readonly string[]).includes(avant.type)) throw new RefusRemplacement(409, REFUS_REMPLACEMENT_TYPE);
        if (avant.statut !== 'ACTIF') throw new RefusRemplacement(409, REFUS_REMPLACEMENT_STATUT);
        if (await tx.ligneContratCommission.findUnique({ where: { contratCompteId: avant.id }, select: { id: true } })) throw new RefusRemplacement(409, REFUS_REMPLACEMENT_FIGE);
        if (demande === avant.remplaceContratId) throw new RefusRemplacement(409, demande === null ? REFUS_REMPLACEMENT_AUCUN : REFUS_REMPLACEMENT_INCHANGE);
        let cible: { id: string; libelle: string } | null = null;
        if (demande !== null) {
          if (!avant.commercialId) throw new RefusRemplacement(409, REFUS_REMPLACEMENT_SANS_COMMERCIAL);
          await verrouillerContratRecurrent(tx, demande);
          const possibles = await designables(tx, avant.id, avant.commercialId);
          const trouve = possibles.find((p) => p.id === demande);
          if (!trouve) throw new RefusRemplacement(409, REFUS_REMPLACEMENT_CIBLE);
          cible = { id: trouve.id, libelle: trouve.libelle };
        }
        const apres = await tx.contratRecurrent.update({ where: { id: avant.id }, data: { remplaceContratId: demande }, include: CONTRAT_RECURRENT_INCLUDE });
        await journaliserContratRecurrent(tx, req, 'REMPLACEMENT', avant.id,
          { remplaceContratId: avant.remplaceContratId, remplaceLibelle: avant.remplaceContrat?.libelle ?? null },
          { remplaceContratId: demande, remplaceLibelle: cible?.libelle ?? null }, motif);
        return apres;
      });
      res.json(decimalToNumber(contrat));
    } catch (error) {
      if (error instanceof RefusRemplacement) return res.status(error.statut).json({ error: error.message });
      if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ error: REFUS_REMPLACEMENT_CIBLE });
      res.status(500).json({ error: 'Désignation du contrat remplacé impossible.' });
    }
  });
}

// Annulation d'un contrat qui désigne un contrat remplacé sans avoir été compté (route du statut, routes.ts, et annulation d'un
// devis, devis/annulation.ts) : la désignation est retirée dans la même transaction, avant le passage à ANNULE (un contrat annulé
// ne s'écrit plus), avec son entrée de journal sous le motif de l'annulation ; le contrat remplacé redevient désignable par le
// contrat qui le recrée vraiment. Un contrat compté garde sa désignation : sa ligne figée ne porte que la différence, et un contrat
// qui le remplacerait à son tour déduit toute la chaîne (commissions/contrats.ts). L'appelant tient le verrou partagé des arrêtés
// (un arrêté en cours ne compte pas le contrat entre cette lecture et l'annulation), puis celui du contrat.
export async function retirerRemplacementAvantAnnulation(
  tx: Prisma.TransactionClient, req: AuthRequest | null, contrat: { id: string; remplaceContratId: string | null }, motif: string,
): Promise<void> {
  if (!contrat.remplaceContratId) return;
  if (await tx.ligneContratCommission.findUnique({ where: { contratCompteId: contrat.id }, select: { id: true } })) return;
  const remplace = await tx.contratRecurrent.findUnique({ where: { id: contrat.remplaceContratId }, select: { libelle: true } });
  await tx.contratRecurrent.update({ where: { id: contrat.id }, data: { remplaceContratId: null } });
  await journaliserContratRecurrent(tx, req, 'REMPLACEMENT', contrat.id,
    { remplaceContratId: contrat.remplaceContratId, remplaceLibelle: remplace?.libelle ?? null }, { remplaceContratId: null, remplaceLibelle: null }, motif);
}
