import type { Express } from 'express';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContrats } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { RefusSiteRenseigne, motifSiteRenseigne, siteDuClient, siteIdSaisi } from '../clients/siteRenseigne';
import { REFUS_CONTRAT_ANNULE, journaliserContrat, verrouillerContratMaintenance } from './metier';

// --- Site d'un contrat de maintenance renseigné après coup (lot QL-2 ; clients/siteRenseigne.ts) ---
// POST /api/contrats-maintenance/:id/site, corps { siteId }. Choix par défaut, à confirmer (cadrage du lot) :
// - comptes : ceux qui créent un contrat (requireGestionContrats : l'administration et l'assistante technique) ;
// - un contrat sans site (« Tous sites / site non précisé » à la création), de tout statut sauf annulé : actif, suspendu
//   et clos compris. Le contrat clos est admis par exception à la modification de sa couverture (« Un contrat clos ne
//   peut plus être modifié. ») : l'option QL-2 vise la facturation d'un contrat récurrent clos, qui imprime le lieu tiré
//   du contrat de maintenance rattaché (QL-1) ;
// - refusé pour un client désactivé (comme la création d'un contrat) ; un site du client du contrat ; journal
//   `SITE_RENSEIGNE`, instantanés avant et après de même forme, motif automatique (motifSiteRenseigne), qu'exige le
//   journal d'un contrat.
// Effets : les visites générées ensuite reçoivent ce site (la génération copie contrat.siteId sous le verrou du
// contrat) ; les visites déjà créées gardent le leur, ou son absence (chacune se renseigne par
// POST /api/interventions/:id/site) ; l'échéance d'un contrat récurrent rattaché copie désormais ce lieu à l'émission
// (le contrat de maintenance n'y est pas verrouillé : le site ne passe que d'absent à renseigné, sans retour).
const INSTANTANE = { client: { select: { id: true, raisonSociale: true, actif: true } }, site: { select: { id: true, nom: true, ville: true } } } as const;

export function enregistrerSiteRenseigneContrat(app: Express): void {
  app.post('/api/contrats-maintenance/:id/site', requireAuth, requireGestionContrats, async (req: AuthRequest, res) => {
    try {
      const id = paramId(req);
      const contrat = await transactionVerifiee(async (tx) => {
        await verrouillerContratMaintenance(tx, id);
        const avant = await tx.contratMaintenance.findUnique({ where: { id }, include: INSTANTANE });
        if (!avant) throw new RefusSiteRenseigne('Contrat de maintenance introuvable.', 404);
        if (avant.statut === 'ANNULE') throw new RefusSiteRenseigne(REFUS_CONTRAT_ANNULE, 409);
        if (avant.siteId) throw new RefusSiteRenseigne('Le contrat a déjà un site.', 409);
        if (!avant.client.actif) throw new RefusSiteRenseigne('Le client de ce contrat est désactivé : réactivez-le avant de renseigner son site.', 409);
        const siteId = siteIdSaisi(req.body);
        if (!siteId) throw new RefusSiteRenseigne('Choisissez le site du contrat.', 400);
        const site = await siteDuClient(tx, siteId, avant.clientId);
        if (!site) throw new RefusSiteRenseigne('Site introuvable.', 404);
        const apres = await tx.contratMaintenance.update({ where: { id }, data: { siteId: site.id }, include: INSTANTANE });
        await journaliserContrat(tx, req, 'SITE_RENSEIGNE', apres, avant, motifSiteRenseigne(site));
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
