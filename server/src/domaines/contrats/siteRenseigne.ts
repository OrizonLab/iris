import type { Express } from 'express';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContrats } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { REFUS_MEME_SITE, REFUS_MOTIF_CORRECTION, REFUS_SITE_COPIE_CONTRAT, RefusSiteRenseigne, motifSiteRenseigne, siteCopieParPieceEmise, siteDuClient, siteIdSaisi } from '../clients/siteRenseigne';
import { verrouillerContratRecurrent } from '../contratsRecurrents/metier';
import { REFUS_CONTRAT_ANNULE, journaliserContrat, motifContratValide, verrouillerContratMaintenance } from './metier';

// --- Site d'un contrat de maintenance renseigné après coup (lot QL-2), ou corrigé (lot V-2) ; clients/siteRenseigne.ts ---
// POST /api/contrats-maintenance/:id/site, corps { siteId } pour renseigner, { siteId, motif } pour corriger. Choix par
// défaut, à confirmer (cadrages de QL-2 et de V-2) :
// - comptes : ceux qui créent un contrat (requireGestionContrats : l'administration et l'assistante technique) ;
// - un contrat de tout statut sauf annulé : actif, suspendu et clos compris ; sans site (« Tous sites / site non précisé »
//   à la création), le site se renseigne ; avec un site, il se corrige (lot V-2) : motif saisi obligatoire
//   (motifContratValide), autre site que l'actuel, refus dès qu'une pièce émise et non annulée a copié le site
//   (siteCopieParPieceEmise : factures du contrat, échéances de tout contrat récurrent auquel il a été rattaché ; une facture
//   annulée et son avoir d'annulation ne comptent plus depuis le lot V-2/R, ni une facture émise à 0,00 € depuis le lot
//   V-2/R0). Le contrat clos se corrige comme il
//   se renseigne (choix par défaut C8 de V-2, à confirmer). Le contrat clos est admis par exception à la modification de sa couverture (« Un contrat clos ne
//   peut plus être modifié. ») : l'option QL-2 vise la facturation d'un contrat récurrent clos, qui imprime le lieu tiré
//   du contrat de maintenance rattaché (QL-1) ;
// - refusé pour un client désactivé (comme la création d'un contrat) ; un site du client du contrat ; journal
//   `SITE_RENSEIGNE` (motif automatique, motifSiteRenseigne) ou `SITE_CORRIGE` (motif saisi), instantanés avant et après
//   de même forme ; le journal d'un contrat exige un motif.
// Effets : les visites générées ensuite reçoivent ce site (la génération copie contrat.siteId sous le verrou du
// contrat) ; les visites déjà créées gardent le leur, ou son absence (chacune se renseigne ou se corrige par
// POST /api/interventions/:id/site) ; l'échéance d'un contrat récurrent rattaché copie désormais ce lieu à l'émission.
// Verrous (choix par défaut C7 de V-2) : l'émission d'une échéance lit le contrat récurrent FOR SHARE et le contrat de
// maintenance rattaché sans verrou (enTete.ts, copiesLieuExecution) ; la saisie et la correction verrouillent donc le
// contrat récurrent rattaché (lu sans verrou) FOR UPDATE avant le contrat de maintenance, dans l'ordre du rattachement,
// puis relisent le contrat : un rattachement changé entre-temps donne 409. Le choix entre saisie et correction se fait sur
// cette relecture. L'émission d'une facture du contrat le lit FOR SHARE (refuserOrigineAnnulee).
const CONFLIT_RATTACHEMENT = 'Conflit concurrent : le rattachement du contrat a changé ; rechargez la liste et réessayez.';
const INSTANTANE = { client: { select: { id: true, raisonSociale: true, actif: true } }, site: { select: { id: true, nom: true, ville: true } } } as const;

export function enregistrerSiteRenseigneContrat(app: Express): void {
  app.post('/api/contrats-maintenance/:id/site', requireAuth, requireGestionContrats, async (req: AuthRequest, res) => {
    try {
      const id = paramId(req);
      const contrat = await transactionVerifiee(async (tx) => {
        const rattachement = (await tx.contratMaintenance.findUnique({ where: { id }, select: { contratRecurrentId: true } }))?.contratRecurrentId ?? null;
        if (rattachement) await verrouillerContratRecurrent(tx, rattachement);
        await verrouillerContratMaintenance(tx, id);
        const avant = await tx.contratMaintenance.findUnique({ where: { id }, include: INSTANTANE });
        if (!avant) throw new RefusSiteRenseigne('Contrat de maintenance introuvable.', 404);
        if (avant.contratRecurrentId !== rattachement) throw new RefusSiteRenseigne(CONFLIT_RATTACHEMENT, 409);
        if (avant.statut === 'ANNULE') throw new RefusSiteRenseigne(REFUS_CONTRAT_ANNULE, 409);
        const ancienSiteId = avant.siteId;
        if (!avant.client.actif) throw new RefusSiteRenseigne('Le client de ce contrat est désactivé : réactivez-le avant de renseigner son site.', 409);
        if (ancienSiteId && await siteCopieParPieceEmise(tx, { contratMaintenanceId: id, contratRecurrentId: avant.contratRecurrentId })) throw new RefusSiteRenseigne(REFUS_SITE_COPIE_CONTRAT, 409);
        const siteId = siteIdSaisi(req.body);
        if (!siteId) throw new RefusSiteRenseigne('Choisissez le site du contrat.', 400);
        const site = await siteDuClient(tx, siteId, avant.clientId);
        if (!site) throw new RefusSiteRenseigne('Site introuvable.', 404);
        let motif = motifSiteRenseigne(site);
        if (ancienSiteId) {
          if (site.id === ancienSiteId) throw new RefusSiteRenseigne(REFUS_MEME_SITE, 400);
          const saisi = motifContratValide((req.body as { motif?: unknown } | null | undefined)?.motif);
          if (!saisi) throw new RefusSiteRenseigne(REFUS_MOTIF_CORRECTION, 400);
          motif = saisi;
        }
        const apres = await tx.contratMaintenance.update({ where: { id }, data: { siteId: site.id }, include: INSTANTANE });
        await journaliserContrat(tx, req, ancienSiteId ? 'SITE_CORRIGE' : 'SITE_RENSEIGNE', apres, avant, motif);
        return apres;
      });
      res.json(decimalToNumber(contrat));
    } catch (error) {
      if (error instanceof RefusSiteRenseigne) return res.status(error.status).json({ error: error.message });
      console.error('Erreur de la saisie du site d’un contrat de maintenance', error);
      res.status(500).json({ error: 'Saisie du site du contrat impossible.' });
    }
  });
}
