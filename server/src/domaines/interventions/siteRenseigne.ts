import type { Express } from 'express';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { blockCommercial } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { verrouillerContratMaintenance } from '../contrats/metier';
import { REFUS_MEME_SITE, REFUS_MOTIF_CORRECTION, REFUS_SITE_COPIE, RefusSiteRenseigne, motifSiteRenseigne, siteCopieParPieceEmise, siteDuClient, siteIdSaisi } from '../clients/siteRenseigne';
import { estConflitTransactionCout, estEncadrementCoutIntervention, exposerIntervention, journaliserIntervention } from './metier';
import { interventionDansPerimetre, motifInterventionValide, verrouillerIntervention } from './comptesRendus';
import { interventionDAffaireAnnulee, refusAffaireAnnulee } from './affaireAnnulee';

// --- Site d'une intervention renseigné après coup (lot QL-2), ou corrigé (lot V-2) ; clients/siteRenseigne.ts ---
// POST /api/interventions/:id/site, corps { siteId } pour renseigner, { siteId, motif } pour corriger. Choix par défaut, à
// confirmer (cadrage de QL-2, B1 et B2 du contrôle de cohérence ; cadrage de V-2) :
// - comptes : ceux qui créent une intervention, l'encadrement du SAV (estEncadrementCoutIntervention : l'administration,
//   directeur compris, le conducteur de travaux et l'assistante technique), dans leur périmètre de lecture relu sous le
//   verrou de l'intervention (404 au-delà) ; les autres types de compte reçoivent 403 sans lecture, comme à la création ;
// - une intervention de tout statut sauf annulée (terminée comprise : cas ordinaire au moment de facturer) ; sans site, le
//   site se renseigne ; avec un site, il se corrige (lot V-2) : motif saisi obligatoire (motifInterventionValide), autre
//   site que l'actuel, refus dès qu'une pièce émise et non annulée de l'intervention a copié le site
//   (siteCopieParPieceEmise ; une facture annulée et son avoir d'annulation ne comptent plus depuis le lot V-2/R, ni une
//   facture émise à 0,00 € depuis le lot V-2/R0) ; mêmes
//   comptes et mêmes refus que la saisie ;
// - refusée pour l'intervention d'une affaire annulée (réponse 4 de Nelson du 05-12-2026, affaireAnnulee.ts), pour la
//   visite d'un contrat annulé (sa facture est refusée) et pour un client désactivé (comme la création d'une suite) ;
// - un site du client de l'intervention ; journal SAV `SITE_RENSEIGNE` (motif automatique, motifSiteRenseigne) ou
//   `SITE_CORRIGE` (motif saisi), instantanés avant et après de même forme.
// Ordre des refus : rôle, périmètre, état propre à l'action (annulée), affaire annulée, contrat annulé, client désactivé,
// pièce émise qui a copié le site (correction), puis la saisie (site absent, site d'un autre client ; en correction, même
// site, motif). Effets : le PDF du compte rendu lit le site en direct (un compte rendu déjà envoyé se réimprime avec le
// site corrigé) ; une facture émise garde ses copies ; un brouillon perd son signal « Lieu des travaux absent » et
// l'émission copie le site (enTete.ts, copiesLieuExecution, sous le verrou partagé de l'intervention, que le verrou
// exclusif de la saisie et de la correction sérialise) ; une suite déjà créée garde son site (copié à sa création).
// Verrous : l'intervention (FOR UPDATE), puis, pour une visite, son contrat (FOR UPDATE), puis l'affaire (FOR SHARE) :
// l'ordre de la création d'une suite (suites.ts).
const INSTANTANE = { client: { select: { id: true, raisonSociale: true } }, site: { select: { id: true, nom: true, ville: true } } } as const;

export function enregistrerSiteRenseigneIntervention(app: Express): void {
  app.post('/api/interventions/:id/site', requireAuth, blockCommercial, async (req: AuthRequest, res) => {
    try {
      if (!estEncadrementCoutIntervention(req.user?.role)) return res.status(403).json({ error: 'Saisie du site réservée à l’encadrement SAV.' });
      const id = paramId(req);
      const intervention = await transactionVerifiee(async (tx) => {
        const statut = await verrouillerIntervention(tx, id, 'FOR UPDATE');
        if (!statut || !await interventionDansPerimetre(tx, id, req.user!)) throw new RefusSiteRenseigne('Intervention introuvable.', 404);
        const avant = await tx.intervention.findUniqueOrThrow({ where: { id }, include: INSTANTANE });
        if (avant.statut === 'ANNULEE') throw new RefusSiteRenseigne('Une intervention annulée ne reçoit plus de site.', 409);
        const ancienSiteId = avant.siteId;
        if (avant.contratMaintenanceId) {
          await verrouillerContratMaintenance(tx, avant.contratMaintenanceId);
        }
        if (await interventionDAffaireAnnulee(tx, id)) throw new RefusSiteRenseigne(refusAffaireAnnulee('son site ne peut plus être renseigné'), 409);
        if (avant.contratMaintenanceId) {
          const contrat = await tx.contratMaintenance.findUniqueOrThrow({ where: { id: avant.contratMaintenanceId }, select: { statut: true } });
          if (contrat.statut === 'ANNULE') throw new RefusSiteRenseigne('Le contrat de cette visite a été annulé avec son devis : le site de la visite ne se renseigne plus.', 409);
        }
        const client = await tx.client.findUniqueOrThrow({ where: { id: avant.clientId }, select: { actif: true } });
        if (!client.actif) throw new RefusSiteRenseigne('Le client de cette intervention est désactivé : réactivez-le avant de renseigner son site.', 409);
        if (ancienSiteId && await siteCopieParPieceEmise(tx, { interventionId: id })) throw new RefusSiteRenseigne(REFUS_SITE_COPIE, 409);
        const siteId = siteIdSaisi(req.body);
        if (!siteId) throw new RefusSiteRenseigne('Choisissez le site de l’intervention.', 400);
        const site = await siteDuClient(tx, siteId, avant.clientId);
        if (!site) throw new RefusSiteRenseigne('Site introuvable pour ce client.', 404);
        let motif = motifSiteRenseigne(site);
        if (ancienSiteId) {
          if (site.id === ancienSiteId) throw new RefusSiteRenseigne(REFUS_MEME_SITE, 400);
          const saisi = motifInterventionValide((req.body as { motif?: unknown } | null | undefined)?.motif);
          if (!saisi) throw new RefusSiteRenseigne(REFUS_MOTIF_CORRECTION, 400);
          motif = saisi;
        }
        const apres = await tx.intervention.update({ where: { id }, data: { siteId: site.id }, include: INSTANTANE });
        await journaliserIntervention(tx, req, ancienSiteId ? 'SITE_CORRIGE' : 'SITE_RENSEIGNE', apres, avant, motif);
        return apres;
      });
      res.json(decimalToNumber(exposerIntervention(intervention)));
    } catch (error) {
      if (error instanceof RefusSiteRenseigne) return res.status(error.status).json({ error: error.message });
      if (estConflitTransactionCout(error)) return res.status(409).json({ error: 'Conflit concurrent : le site n’a pas été renseigné.' });
      console.error('Erreur de la saisie du site d’une intervention', error);
      res.status(500).json({ error: 'Saisie du site de l’intervention impossible.' });
    }
  });
}
