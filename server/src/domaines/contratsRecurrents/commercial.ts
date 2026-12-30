import type { Express } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { decimalToNumber } from '../../commun/montants';
import { COMMERCIAL_OR_FILTER } from '../../droits/roles';
import { type AuthRequest, requireAuth } from '../../http/auth';
import type { ApiRequest } from '../../http/cles-api';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { dernierJourArrete } from '../commissions/arretes';
import { lireArretes } from '../commissions/releve';
import { motifContratValide } from '../contrats/metier';
import { verrouillerArretesPartage } from '../utilisateurs/finContrat';
import { CONTRAT_RECURRENT_INCLUDE, journaliserContratRecurrent, verrouillerContratRecurrent } from './metier';

// ---------------------------------------------------------------------------
// Commercial d'un contrat récurrent (lot (i), sous-lot I-4a ; cadrage d'I-4, version 2, #1080, commentaire 8185095911, règle 3).
// Sources : règle 8 du cadrage du lot, validée par Nelson le 27-12-2026 (Q-I-11, « Oui, telles quelles ») : « commercial
// facultatif sur le contrat, modifiable tant que son mois n'est pas arrêté » ; Q-I-7, « Dans le plan, hors maintenance ».
// - Facultatif, jamais sur un contrat de maintenance (contrainte en base) ; un compte commercial actif, comme sur le devis (I-1c).
// - Saisi à la création, ou ensuite par cette route, avec un motif et au journal du contrat (CHANGEMENT_COMMERCIAL), par les
//   comptes qui gèrent les contrats récurrents. Les routes du registre sont en session seulement (une clé d'intégration
//   reçoit 401 de requireAuth) ; le refus 403 d'une clé ci-dessous n'est qu'une défense en profondeur, comme sur le devis.
// - Il ne s'ajoute, ne se change ni ne se retire plus une fois arrêté le mois de commission de la signature (B1 du contrôle de
//   cohérence du cadrage ; lecture la plus restrictive, règle 5 de la méthode) : jour de signature au plus tard au dernier jour
//   arrêté, mois réputés arrêtés compris. Sans date de signature, il reste modifiable, sauf sur un contrat compté (plus bas).
//   Un contrat figé par un arrêté (I-4b-2a) n'a plus toujours sa signature dans un mois arrêté (date corrigée ou vidée depuis la
//   réponse de Nelson du 30-12-2026) : le refus propre au contrat compté, plus bas, le couvre.
//   Un contrat créé après l'arrêté de son mois garde le commercial saisi à sa création : il sera compté comme contrat tardif.
// - Il ne se fige pas avec les options à la première facture : la commission ne dépend pas de la facturation.
// - Il ne se change plus sur un contrat compté à un arrêté, même si sa date de signature a été corrigée vers un mois ouvert
//   (réponse de Nelson du 30-12-2026, « Correction motivée, sans second compte ») : sa commission est figée.
// - Il ne se change pas sur un contrat qui désigne le contrat qu'il remplace (sous-lot I-4b-2b, remplacement.ts) : la différence
//   se calcule avec la commission comptée pour le même commercial ; la désignation se retire d'abord.
// Aucun montant n'est calculé ici (I-4b).
// ---------------------------------------------------------------------------

export const REFUS_CLE_COMMERCIAL_CONTRAT = 'Une clé d’intégration ne choisit pas le commercial d’un contrat : il se choisit en session.';
export const REFUS_COMMERCIAL_MAINTENANCE = 'Un contrat de maintenance n’a pas de commercial : les commissions sur contrat valent pour les abonnements et les locations.';
export const REFUS_COMMERCIAL_CONTRAT_INCONNU = 'Commercial introuvable ou désactivé : choisissez un commercial actif.';
export const REFUS_COMMERCIAL_CONTRAT_INVALIDE = 'Commercial du contrat invalide.';
export const REFUS_COMMERCIAL_MOIS_ARRETE = 'Le mois de commission de la signature de ce contrat est arrêté : son commercial ne se change plus. Une erreur se corrige par une régularisation motivée.';
export const REFUS_COMMERCIAL_INCHANGE = 'Ce contrat a déjà ce commercial.';
export const REFUS_COMMERCIAL_COMPTE = 'La commission de ce contrat est comptée et figée à un arrêté : son commercial ne se change plus. Une erreur se corrige par une régularisation motivée.';
export const REFUS_COMMERCIAL_REMPLACEMENT = 'Ce contrat désigne le contrat qu’il remplace : retirez d’abord la désignation pour changer de commercial.';
export const REFUS_COMMERCIAL_CONTRAT_TERMINAL = 'Un contrat récurrent terminé ou annulé ne se modifie plus.';
const MOTIF_OBLIGATOIRE = 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.';
const REFUS_INTROUVABLE = 'Contrat récurrent introuvable.';

export class RefusCommercialContrat extends Error {
  constructor(readonly statut: number, message: string) { super(message); }
}

// Commercial demandé : null ou chaîne vide pour aucun ; sinon un compte commercial actif.
async function lireDemande(tx: Prisma.TransactionClient, brut: unknown): Promise<string | null> {
  if (brut !== null && brut !== undefined && typeof brut !== 'string') throw new RefusCommercialContrat(400, REFUS_COMMERCIAL_CONTRAT_INVALIDE);
  const demande = typeof brut === 'string' && brut.trim() ? brut.trim() : null;
  if (demande !== null && !await tx.user.findFirst({ where: { id: demande, actif: true, OR: COMMERCIAL_OR_FILTER }, select: { id: true } })) {
    throw new RefusCommercialContrat(400, REFUS_COMMERCIAL_CONTRAT_INCONNU);
  }
  return demande;
}

// Commercial lu à la création d'un contrat (clé absente : aucun). Refus avant toute écriture.
export async function lireCommercialCreation(tx: Prisma.TransactionClient, req: AuthRequest, body: Record<string, unknown>, type: string): Promise<string | null> {
  if (!('commercialId' in body)) return null;
  const vide = body.commercialId === null || body.commercialId === '';
  if (!vide && (req as ApiRequest).apiKey) throw new RefusCommercialContrat(403, REFUS_CLE_COMMERCIAL_CONTRAT);
  if (!vide && type === 'MAINTENANCE') throw new RefusCommercialContrat(400, REFUS_COMMERCIAL_MAINTENANCE);
  return lireDemande(tx, body.commercialId);
}

const nomDe = async (tx: Prisma.TransactionClient, id: string | null) => (id ? (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null : null);

export function enregistrerRouteCommercialContrat(app: Express): void {
  // Changement du commercial d'un contrat (ajout, remplacement ou retrait), motivé. Verrou partagé des arrêtés pris en tête de
  // transaction, avant le verrou du contrat (même ordre que les routes des comptes, finContrat.ts) : un arrêté en cours attend.
  app.patch('/api/contrats-recurrents/:id/commercial', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if ((req as ApiRequest).apiKey) return res.status(403).json({ error: REFUS_CLE_COMMERCIAL_CONTRAT });
      if (!('commercialId' in body)) return res.status(400).json({ error: REFUS_COMMERCIAL_CONTRAT_INVALIDE });
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const contrat = await transactionVerifiee(async (tx) => {
        await verrouillerArretesPartage(tx);
        await verrouillerContratRecurrent(tx, paramId(req));
        const avant = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: CONTRAT_RECURRENT_INCLUDE });
        if (!avant) throw new RefusCommercialContrat(404, REFUS_INTROUVABLE);
        if (avant.type === 'MAINTENANCE') throw new RefusCommercialContrat(409, REFUS_COMMERCIAL_MAINTENANCE);
        if (avant.statut !== 'ACTIF') throw new RefusCommercialContrat(409, REFUS_COMMERCIAL_CONTRAT_TERMINAL);
        const dernier = dernierJourArrete(await lireArretes(tx));
        if (avant.dateSignature && dernier && avant.dateSignature.toISOString().slice(0, 10) <= dernier) {
          throw new RefusCommercialContrat(409, REFUS_COMMERCIAL_MOIS_ARRETE);
        }
        // Contrat compté à un arrêté (date de signature corrigée ensuite vers un mois ouvert, réponse de Nelson du 30-12-2026) : sa
        // commission est figée sur le relevé de son commercial ; il ne se change plus.
        if (await tx.ligneContratCommission.findUnique({ where: { contratCompteId: avant.id }, select: { id: true } })) {
          throw new RefusCommercialContrat(409, REFUS_COMMERCIAL_COMPTE);
        }
        const demande = await lireDemande(tx, body.commercialId);
        if (demande === avant.commercialId) throw new RefusCommercialContrat(409, REFUS_COMMERCIAL_INCHANGE);
        // Contrat qui en remplace un autre (sous-lot I-4b-2b) : la différence se calcule avec la commission comptée pour le même
        // commercial ; la désignation se retire d'abord (remplacement.ts).
        if (avant.remplaceContratId) throw new RefusCommercialContrat(409, REFUS_COMMERCIAL_REMPLACEMENT);
        const apres = await tx.contratRecurrent.update({ where: { id: avant.id }, data: { commercialId: demande }, include: CONTRAT_RECURRENT_INCLUDE });
        await journaliserContratRecurrent(tx, req, 'CHANGEMENT_COMMERCIAL', avant.id,
          { commercialId: avant.commercialId, commercialNom: await nomDe(tx, avant.commercialId) },
          { commercialId: demande, commercialNom: await nomDe(tx, demande) }, motif);
        return apres;
      });
      res.json(decimalToNumber(contrat));
    } catch (error) {
      if (error instanceof RefusCommercialContrat) return res.status(error.statut).json({ error: error.message });
      res.status(500).json({ error: 'Changement du commercial du contrat impossible.' });
    }
  });
}

// Date de signature d'un contrat signé dans un mois de commission arrêté : bloquée par #1132 (N1 de l'audit des droits de #1129),
// elle se corrige depuis la réponse de Nelson du 30-12-2026 à la question N1 de #1133, « Correction motivée, sans second compte »
// (#1080, commentaire 8225451675) : « Le gestionnaire des contrats corrige la date avec un motif journalisé. Une commission déjà
// comptée reste figée et n'est jamais recomptée ; sinon le contrat compte selon la nouvelle date. » La correction passe par la
// modification du contrat (routes.ts, motif obligatoire, journal MODIFICATION) ; un contrat compté à un arrêté n'est plus lu par le
// calcul (commissions/contrats.ts, filtreContrats) et son commercial ne se change plus (REFUS_COMMERCIAL_COMPTE, plus haut).

// Lecture de la fiche du contrat (texte T28) : le jour de signature tombe-t-il dans un mois arrêté (ou réputé arrêté) ?
export async function signatureDansMoisArrete(dateSignature: Date | null): Promise<boolean> {
  if (!dateSignature) return false;
  const dernier = dernierJourArrete(await lireArretes(prisma));
  return dernier !== null && dateSignature.toISOString().slice(0, 10) <= dernier;
}
