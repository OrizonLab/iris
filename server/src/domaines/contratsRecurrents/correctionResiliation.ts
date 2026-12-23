import type { Express } from 'express';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { ajouterJoursCivils, dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { motifContratValide } from '../contrats/metier';
import { CONTRAT_RECURRENT_INCLUDE, aujourdhuiSociete, journaliserContratRecurrent, verrouillerContratRecurrent } from './metier';
import { EcheancierHorsLimites, calculerEcheancier } from './echeancier';
import { EngagementRestantRefuse, termeEngagementRestant } from './engagementRestantCalcul';
import { factureEngagementRestantExistante } from './engagementRestant';
import { ecartConcordance, jourFr } from './facturationCalcul';
import { echeancesFigees } from './facturation';
import { facturesVisibles } from '../factures/droits';
import {
  MOTIF_OBLIGATOIRE, REFUS_AUCUNE_RESILIATION, REFUS_INTROUVABLE, REFUS_TERMINAL, type Refus, avertissementMaintenance, avertissementsDeLaDateEffet, enDate, refusDateEffet,
} from './resiliation';

// Correction motivée de la date d'effet d'une résiliation notée (lot K-3a-4 ; issue #995). Réponse de Nelson du 23-12-2026 à
// 06:48:42 UTC, « Oui, correction motivée », à la carte « Permettre de corriger une date d'effet de résiliation passée, saisie par
// erreur ? » ; conséquence lue sur la carte : « Une date d'effet passée se corrige avec un motif, journalisé ; la facturation suit
// la nouvelle date (lot à part, avec audit des montants). » Choix par défaut, à confirmer (corps de la PR) :
// - ouverte quand la date notée est passée (avant, l'annulation avec l'accord du client reste la voie, B1 du contrôle du
//   cadrage) ; la date corrigée peut être future ;
// - seule la date d'effet se corrige (et le terme qui en découle, avec la facturation jusqu'au terme), aux mêmes règles qu'à la
//   saisie, appliquées à la réception, à l'initiative et à la nature notées ; l'éligibilité à la facturation jusqu'au terme
//   n'est pas rejugée ;
// - refusée après un crédit de la part après la date d'effet ou une facture de l'engagement restant (refus provisoire, question
//   posée à Nelson le 23-12-2026 ; gardes en base garder_resiliation_creditee et garder_engagement_restant_contrat) ;
// - refusée si une facture d'échéance ne concorde plus (B3) : une échéance qui finit au plus tard à la date corrigée concorde avec
//   l'échéancier à cette date ; une échéance qui finit après concorde avec l'échéancier sans résiliation (même test que l'avoir de
//   résiliation, qui la créditera) ;
// - aucune facture ni aucun avoir n'est écrit ; avec une date plus tardive, les jours entre les deux dates relèvent des échéances du
//   contrat, au prix gelé à la résiliation (« Non, prix gelé à la résiliation ») ; ceux qui ne sont pas encore facturés le sont par
//   leur facture d'échéance ; la facturation automatique ne la crée qu'à partir de sa date de facturation prévue, jamais pour une
//   période qui a déjà porté une facture (brouillon abandonné compris) ou prévue avant son activation, ni pour un client désactivé
//   (B4 ; C1 de la vérification des montants et R-1023-2 de l'avis de l'expert-comptable sur #1023). L'avertissement ne
//   dit pas qu'ils « deviennent dus » : déjà facturés en entier, ou dus au titre de l'engagement restant avec la facturation
//   jusqu'au terme, ils l'étaient déjà (audit des montants de #1023).
// Mêmes droits que la saisie et l'annulation. Horodatage et auteur de la correction sur le contrat (garde en base) ; chaque
// correction au journal (CORRECTION_RESILIATION), avec son motif.

const REFUS_DATE_EFFET_CORRIGEE = 'La date d’effet corrigée (dernier jour du service, inclus) doit être valide au format JJ-MM-AAAA.';
export const REFUS_MEME_DATE = 'La date d’effet corrigée est celle déjà notée : rien n’est corrigé.';
export const refusPasEncorePassee = (effet: string) => `La date d’effet notée, le ${jourFr(effet)}, n’est pas encore passée : pour la changer, annulez la résiliation avec l’accord du client, puis notez-la de nouveau.`;
export const refusConcordanceCorrection = (designation: string, periodeDebut: string) => `Une facture d’échéance ne concorderait plus avec la date d’effet corrigée (ligne « ${designation} », période commençant le ${jourFr(periodeDebut)}) : annulez-la par un avoir total (la contrepassation d’un règlement reçu est réservée à l’administration), ou abandonnez son brouillon, avant de corriger la date d’effet.`;
export const avertissementJoursDus = (depuis: string, jusqua: string) => `Les jours du ${jourFr(depuis)} au ${jourFr(jusqua)} relèvent désormais des échéances du contrat, au prix gelé à la résiliation : ceux qui ne sont pas encore facturés le seront par leur facture d’échéance. Vérifiez qu’elle est créée : la facturation automatique, si elle est activée, ne la crée qu’à partir de sa date de facturation prévue, jamais pour une période qui a déjà porté une facture (même abandonnée ou annulée) ou prévue avant son activation, ni tant que le client est désactivé.`;
export const avertissementTermeDeplace = (avant: string, apres: string) => `Le terme de l’engagement passe du ${jourFr(avant)} au ${jourFr(apres)} : les sommes restant dues courent jusqu’à cette nouvelle date.`;
export const avertissementLigneClose = (designation: string, fin: string) => `La ligne « ${designation} », close le ${jourFr(fin)}, n’est pas facturée au-delà de cette date, même avec la date d’effet corrigée.`;

const jourSaisi = (valeur: unknown): string | null => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
const refus = (statut: number, message: string): { refus: Refus } => ({ refus: { statut, message } });

export function enregistrerRoutesCorrectionResiliation(app: Express): void {
  // Corriger la date d'effet d'une résiliation notée. Refus : saisie invalide, même date, règles de date (400) ; contrat
  // introuvable (404) ; contrat terminé ou annulé, aucune résiliation, date notée pas encore passée, part créditée, engagement
  // restant facturé, facture d'échéance qui ne concorderait plus (409) ; échéancier hors limites (422). Réponse : le contrat et
  // les avertissements qui dépendent de la date (N8 du contrôle du cadrage).
  app.post('/api/contrats-recurrents/:id/resiliation/correction', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const dateEffet = jourSaisi(body.dateEffet);
      if (!dateEffet) return res.status(400).json({ error: REFUS_DATE_EFFET_CORRIGEE });
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: { ...CONTRAT_RECURRENT_INCLUDE, lignes: { orderBy: { ordre: 'asc' } } } });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        if (!contrat.resiliationEffetLe || !contrat.resiliationDemandeLe || !contrat.resiliationNature) return refus(409, REFUS_AUCUNE_RESILIATION);
        const aujourdhui = await aujourdhuiSociete(tx);
        const effetNote = jour(contrat.resiliationEffetLe);
        if (aujourdhui <= effetNote) return refus(409, refusPasEncorePassee(effetNote));
        if (dateEffet === effetNote) return refus(400, REFUS_MEME_DATE);
        const refusDate = refusDateEffet(contrat, contrat.resiliationNature, jour(contrat.resiliationDemandeLe), dateEffet);
        if (refusDate) return { refus: refusDate };
        // Part déjà créditée (lot K-3a-2b) ou engagement restant facturé (lot K-3a-3a) : la date notée fait foi (refus provisoire,
        // question posée à Nelson). Numéro omis hors du périmètre du lecteur, comme à l'annulation.
        const creditee = await tx.echeanceCreditee.findFirst({
          where: { echeanceFacturee: { contratRecurrentId: contrat.id } }, orderBy: { createdAt: 'asc' },
          select: { avoirId: true, avoir: { select: { numero: true } } },
        });
        if (creditee) {
          const lisible = creditee.avoirId !== null && (await tx.facture.count({ where: { AND: [{ id: creditee.avoirId }, facturesVisibles(req.user?.role)] } })) > 0;
          return refus(409, creditee.avoirId === null
            ? 'Une période de ce contrat est notée créditée après la date d’effet : la date d’effet ne se corrige plus, la date notée fait foi.'
            : `Une période de ce contrat a été créditée par ${lisible ? `l’avoir n° ${creditee.avoir?.numero}` : 'un avoir'} après la date d’effet : la date d’effet ne se corrige plus, la date notée fait foi.`);
        }
        const engagement = await factureEngagementRestantExistante(tx, contrat.id);
        if (engagement) {
          const lisible = engagement.numero !== null && (await tx.facture.count({ where: { AND: [{ id: engagement.id }, facturesVisibles(req.user?.role)] } })) > 0;
          return refus(409, `L’engagement restant de cette résiliation est facturé par ${lisible ? `la facture n° ${engagement.numero}` : 'une facture'} : la date d’effet ne se corrige plus, la date notée fait foi.`);
        }
        // Facturation jusqu'au terme : terme recalculé à la date corrigée (textes propres à la correction, N4).
        let termeJusquAuTerme: { terme: string; reconduite: boolean } | null = null;
        if (contrat.resiliationJusquAuTerme) {
          try {
            termeJusquAuTerme = termeEngagementRestant(contrat, dateEffet, 'correction');
          } catch (error) {
            if (error instanceof EngagementRestantRefuse) return refus(error.statut, error.message);
            throw error;
          }
        }
        // Concordance des factures d'échéance (B3) : à la date corrigée pour une échéance qui finit au plus tard à cette date ;
        // sans résiliation pour une échéance qui finit après (elle reste due jusqu'au terme, ou sa part après la borne se crédite).
        try {
          const figees = await echeancesFigees(tx, contrat.id);
          const avecDate = calculerEcheancier({ ...contrat, resiliationEffetLe: dateEffet }, contrat.lignes, aujourdhui).periodes;
          const ecart = ecartConcordance(avecDate, figees, dateEffet);
          if (ecart) return refus(409, refusConcordanceCorrection(ecart.designation, ecart.periodeDebut));
          const apres = figees.filter((f) => f.fin > dateEffet);
          if (apres.length) {
            const sansResiliation = calculerEcheancier({ ...contrat, resiliationEffetLe: null }, contrat.lignes, aujourdhui).periodes;
            const ecartApres = ecartConcordance(sansResiliation, apres);
            if (ecartApres) return refus(409, refusConcordanceCorrection(ecartApres.designation, ecartApres.periodeDebut));
          }
        } catch (error) {
          if (error instanceof EcheancierHorsLimites) return refus(422, error.message);
          throw error;
        }
        const { lignes, ...avant } = contrat;
        const maj = await tx.contratRecurrent.update({
          where: { id: contrat.id },
          data: {
            resiliationEffetLe: enDate(dateEffet),
            ...(termeJusquAuTerme ? { resiliationTermeLe: enDate(termeJusquAuTerme.terme) } : {}),
            resiliationCorrigeeLe: new Date(), resiliationCorrigeeParId: req.user!.id,
          },
          include: CONTRAT_RECURRENT_INCLUDE,
        });
        await journaliserContratRecurrent(tx, req, 'CORRECTION_RESILIATION', contrat.id, avant, maj, motif);
        // Contrat de maintenance rattaché, comme à la saisie (point 1 et N8 du cadrage), avant les autres avertissements.
        const avertissements: string[] = [];
        const maintenance = await avertissementMaintenance(tx, contrat.contratMaintenance);
        if (maintenance) avertissements.push(maintenance);
        avertissements.push(...await avertissementsDeLaDateEffet(tx, contrat.id, dateEffet, termeJusquAuTerme));
        // Terme déplacé par la correction (R-1023-1 de l'avis de l'expert-comptable) : dit avant les jours qui changent de pièce.
        const termeNote = contrat.resiliationTermeLe ? jour(contrat.resiliationTermeLe) : null;
        if (termeJusquAuTerme && termeNote && termeJusquAuTerme.terme !== termeNote) avertissements.push(avertissementTermeDeplace(termeNote, termeJusquAuTerme.terme));
        if (dateEffet > effetNote) avertissements.push(avertissementJoursDus(ajouterJoursCivils(effetNote, 1), dateEffet));
        // Ligne close entre les deux dates, ou avant le terme recalculé (N5) : elle n'est pas facturée au-delà de sa date de fin.
        const borne = termeJusquAuTerme ? termeJusquAuTerme.terme : dateEffet;
        const depuis = dateEffet < effetNote ? dateEffet : effetNote;
        for (const ligne of lignes) {
          const fin = ligne.dateFin ? jour(ligne.dateFin) : null;
          if (fin && fin >= depuis && fin < borne) avertissements.push(avertissementLigneClose(ligne.designation, fin));
        }
        return { contrat: maj, avertissements };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber({ ...resultat.contrat, avertissements: resultat.avertissements }));
    } catch (error) {
      res.status(500).json({ error: 'Correction de la date d’effet impossible.' });
    }
  });
}
