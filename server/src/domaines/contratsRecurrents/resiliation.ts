import type { Express } from 'express';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { ajouterJoursCivils, dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { motifContratValide, verrouillerContratMaintenance } from '../contrats/metier';
import { CONTRAT_RECURRENT_INCLUDE, aujourdhuiSociete, journaliserContratRecurrent, texteSansControle, verrouillerContratRecurrent } from './metier';
import { EcheancierHorsLimites, calculerEcheancier, finEngagement } from './echeancier';
import { ecartConcordance, jourFr } from './facturationCalcul';
import { echeancesFigees } from './facturation';

// Résiliation d'un contrat récurrent (lot K-3a-2a ; issue #995). Réponses de Nelson du 22-12-2026 (cartes de K-3) : « Oui,
// motifs légaux compris », « Au jour près », « Oui, la date d'effet arrête tout », « Avant l'effet, accord noté », « À la
// main », « Non, prix gelé à la résiliation », « Non, Iris avertit seulement ». La résiliation est notée sur le contrat (sept
// colonnes, CHECK et déclencheurs en base) ; sa date d'effet, dernier jour du service inclus, borne toute la facturation
// (echeancier.ts, finFacturationContrat) ; elle s'annule avant son effet, avec l'accord du client noté. Mêmes droits que le
// registre (administration et assistante technique, en session). « Jusqu'au terme » viendra avec son propre sous-lot
// (questions posées à Nelson le 22-12-2026) : la clé est refusée.
// Lectures retenues et choix par défaut, à confirmer (corps de la PR) : date d'effet au plus tôt la veille du même jour,
// préavis mois plus tard (mois plafonnés, comme la fin d'engagement ; exemple E2 de l'avis de l'expert-comptable du
// 22-12-2026), le jour de la demande sans préavis ou pour un motif légal ; motifs du code de la consommation réservés à un
// client consommateur ou non-professionnel (régime « Oui », ou client particulier) ; défaut d'information seulement après la
// reconduction tacite (L215-1) ; demande au plus tard aujourd'hui ; accord du client daté entre la demande et aujourd'hui.

export const INITIATIVES_RESILIATION = ['CLIENT', 'SOCIETE'] as const;
export const NATURES_RESILIATION = ['ORDINAIRE', 'DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'] as const;
const NATURES_CONSOMMATEUR = ['DEFAUT_INFORMATION', 'RETRACTATION'];

const MOTIF_OBLIGATOIRE = 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.';
const REFUS_INTROUVABLE = 'Contrat récurrent introuvable.';
const REFUS_TERMINAL = 'Un contrat récurrent terminé ou annulé ne se modifie plus.';
const REFUS_DATE_DEMANDE = 'La date de la demande doit être valide au format JJ-MM-AAAA.';
const REFUS_DATE_EFFET = 'La date d’effet (dernier jour du service, inclus) doit être valide au format JJ-MM-AAAA.';
const REFUS_INITIATIVE = 'Indiquez l’initiative de la résiliation : le client ou la société.';
const REFUS_NATURE = 'Indiquez la nature de la résiliation : ordinaire, avec le préavis du contrat, ou un motif légal (défaut d’information, rétractation, faute du prestataire, motif prévu au contrat).';
const REFUS_JUSQU_AU_TERME = 'La facturation jusqu’au terme n’est pas encore disponible : notez la résiliation sans elle.';
const REFUS_DEJA_NOTEE = 'Une résiliation est déjà notée sur ce contrat : annulez-la avant d’en noter une autre.';
const REFUS_DEMANDE_FUTURE = 'La date de la demande ne peut pas être future.';
const REFUS_MOTIF_LEGAL_SOCIETE = 'Un motif légal de résiliation est à l’initiative du client.';
const REFUS_MOTIF_CONSOMMATEUR = 'Ce motif (défaut d’information ou rétractation) ne vaut que pour un client consommateur ou non-professionnel.';
const REFUS_PREAVIS_NON_RENSEIGNE = 'Le préavis du contrat n’est pas renseigné : renseignez-le avant de noter une résiliation ordinaire.';
const REFUS_AUCUNE_RESILIATION = 'Aucune résiliation n’est notée sur ce contrat.';
const REFUS_MOYEN_ACCORD = 'Indiquez le moyen de l’accord du client (de 3 à 100 caractères, sans caractère de contrôle), par exemple « courriel du client ».';
const REFUS_DATE_ACCORD = 'La date de l’accord du client doit être valide au format JJ-MM-AAAA.';

export const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
// Jour saisi (JJ-MM-AAAA, AAAA-MM-JJ ou date-heure ISO, lue au jour écrit), rendu en AAAA-MM-JJ pour les comparaisons.
const jourSaisi = (valeur: unknown): string | null => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
type Refus = { statut: number; message: string };
const refus = (statut: number, message: string): { refus: Refus } => ({ refus: { statut, message } });

// Date d'effet au plus tôt : ordinaire, la veille du même jour, préavis mois après la demande (mois plafonnés, comme la fin
// d'engagement), ou le jour de la demande sans préavis ; motif légal, le jour de la demande, sans préavis (R-K3-3).
export function dateEffetAuPlusTot(dateDemande: string, nature: string, preavisMois: number): string {
  if (nature !== 'ORDINAIRE' || preavisMois === 0) return dateDemande;
  return finEngagement(dateDemande, preavisMois) as string;
}

// Avertissement d'un contrat de maintenance actif ou suspendu rattaché (« Non, Iris avertit seulement » ; la clôture reste
// refusée tant qu'il l'est, « 2. A »). Le statut est relu sous son verrou, pris après celui du contrat récurrent.
export async function avertissementMaintenance(tx: Parameters<typeof verrouillerContratMaintenance>[0], maintenance: { id: string; titre: string } | null): Promise<string | null> {
  if (!maintenance) return null;
  await verrouillerContratMaintenance(tx, maintenance.id);
  const lu = await tx.contratMaintenance.findUniqueOrThrow({ where: { id: maintenance.id }, select: { statut: true } });
  if (!['ACTIF', 'SUSPENDU'].includes(lu.statut)) return null;
  return `Le contrat de maintenance « ${maintenance.titre} » est rattaché : il n’est pas résilié. Résiliez-le ou détachez-le avant la clôture de ce contrat.`;
}

export function enregistrerRoutesResiliation(app: Express): void {
  // Noter une résiliation : contrat actif sans résiliation notée, à tout moment, même après une facture. Refus : saisie invalide
  // (400), contrat introuvable (404), contrat terminé ou annulé, résiliation déjà notée, préavis non renseigné (409). Réponse :
  // le contrat, avec ses avertissements (contrat de maintenance rattaché, périodes déjà facturées au-delà de la date d'effet,
  // résiliation par la société d'un contrat de consommateur sans préavis).
  app.post('/api/contrats-recurrents/:id/resiliation', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const dateDemande = jourSaisi(body.dateDemande);
      if (!dateDemande) return res.status(400).json({ error: REFUS_DATE_DEMANDE });
      const initiative = String(body.initiative ?? '');
      if (!(INITIATIVES_RESILIATION as readonly string[]).includes(initiative)) return res.status(400).json({ error: REFUS_INITIATIVE });
      const nature = String(body.nature ?? '');
      if (!(NATURES_RESILIATION as readonly string[]).includes(nature)) return res.status(400).json({ error: REFUS_NATURE });
      const dateEffet = jourSaisi(body.dateEffet);
      if (!dateEffet) return res.status(400).json({ error: REFUS_DATE_EFFET });
      if (body.jusquAuTerme !== undefined && body.jusquAuTerme !== null && body.jusquAuTerme !== false) return res.status(400).json({ error: REFUS_JUSQU_AU_TERME });
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      if (initiative === 'SOCIETE' && nature !== 'ORDINAIRE') return res.status(400).json({ error: REFUS_MOTIF_LEGAL_SOCIETE });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: CONTRAT_RECURRENT_INCLUDE });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        if (contrat.resiliationEffetLe) return refus(409, REFUS_DEJA_NOTEE);
        const aujourdhui = await aujourdhuiSociete(tx);
        if (dateDemande > aujourdhui) return refus(400, REFUS_DEMANDE_FUTURE);
        const { typeClient } = await tx.client.findUniqueOrThrow({ where: { id: contrat.clientId }, select: { typeClient: true } });
        const consommateur = contrat.regimeConsommateur === true || typeClient === 'PARTICULIER';
        if (NATURES_CONSOMMATEUR.includes(nature) && !consommateur) return refus(400, REFUS_MOTIF_CONSOMMATEUR);
        const debut = jour(contrat.dateDebut);
        const finEng = finEngagement(debut, contrat.dureeEngagementMois);
        if (nature === 'DEFAUT_INFORMATION') {
          // L215-1 : la résiliation à tout moment ne vaut qu'à compter de la date de reconduction.
          if (contrat.reconductionTacite !== true || !finEng) return refus(400, 'Le défaut d’information avant reconduction (L215-1) ne vaut que pour un contrat à reconduction tacite.');
          if (dateDemande <= finEng) return refus(400, `Le défaut d’information avant reconduction (L215-1) ne vaut qu’à compter de la reconduction tacite du contrat, après le ${jourFr(finEng)}.`);
        }
        if (nature === 'ORDINAIRE' && contrat.preavisMois === null) return refus(409, REFUS_PREAVIS_NON_RENSEIGNE);
        const auPlusTot = dateEffetAuPlusTot(dateDemande, nature, contrat.preavisMois ?? 0);
        if (dateEffet < auPlusTot) {
          const raison = nature === 'ORDINAIRE' && (contrat.preavisMois ?? 0) > 0 ? `la demande plus le préavis de ${contrat.preavisMois} mois` : 'le jour de la demande';
          return refus(400, `La date d’effet est au plus tôt le ${jourFr(auPlusTot)} (${raison}).`);
        }
        const veilleDebut = ajouterJoursCivils(debut, -1);
        if (dateEffet < veilleDebut) return refus(400, `La date d’effet est au plus tôt la veille de la date de début du contrat, le ${jourFr(veilleDebut)}.`);
        if (contrat.reconductionTacite === false && finEng && dateEffet > finEng) {
          return refus(400, `Le contrat s’arrête déjà le ${jourFr(finEng)}, à la fin de son engagement sans reconduction tacite : la date d’effet ne peut pas être plus tardive.`);
        }
        const maj = await tx.contratRecurrent.update({
          where: { id: contrat.id },
          data: {
            resiliationDemandeLe: enDate(dateDemande), resiliationInitiative: initiative, resiliationNature: nature, resiliationEffetLe: enDate(dateEffet),
            resiliationMotif: motif, resiliationNoteeParId: req.user!.id, resiliationNoteeLe: new Date(),
          },
          include: CONTRAT_RECURRENT_INCLUDE,
        });
        await journaliserContratRecurrent(tx, req, 'RESILIATION', contrat.id, contrat, maj, motif);
        const avertissements: string[] = [];
        const maintenance = await avertissementMaintenance(tx, contrat.contratMaintenance);
        if (maintenance) avertissements.push(maintenance);
        const auDela = await tx.echeanceFacturee.findMany({
          where: { contratRecurrentId: contrat.id, annulee: false, fin: { gt: enDate(dateEffet) } }, select: { periodeDebut: true }, distinct: ['periodeDebut'],
        });
        if (auDela.length) {
          avertissements.push(`${auDela.length === 1 ? 'Une période est déjà facturée' : `${auDela.length} périodes sont déjà facturées`} au-delà de la date d’effet : annulez leur facture par un avoir total, ou abandonnez leur brouillon, puis créez la facture de la période raccourcie.`);
        }
        // R212-2, 4° (avis de l'expert-comptable du 22-12-2026, R-K3-5, source lue) : avertissement seul, choix par défaut, à confirmer.
        if (initiative === 'SOCIETE' && consommateur && (contrat.preavisMois ?? 0) === 0) {
          avertissements.push('Résiliation par la société d’un contrat de consommateur ou de non-professionnel sans préavis : le code de la consommation exige un préavis raisonnable (R212-2, 4°). Vérifiez-le avec votre conseil.');
        }
        return { contrat: maj, avertissements };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber({ ...resultat.contrat, avertissements: resultat.avertissements }));
    } catch (error) {
      res.status(500).json({ error: 'Résiliation du contrat récurrent impossible.' });
    }
  });

  // Annuler une résiliation notée (« Avant l'effet, accord noté » ; R-K3-6) : jusqu'au jour de sa date d'effet inclus, avec un
  // motif et l'accord du client (date, moyen), journalisés ; les colonnes de la résiliation redeviennent vides. Refusée (409)
  // si une facture d'échéance couvre la période raccourcie par la résiliation : la période rallongée ne concorderait plus
  // (B2 du contrôle du cadrage) ; son avoir total vient d'abord.
  app.post('/api/contrats-recurrents/:id/resiliation/annulation', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const dateAccord = jourSaisi(body.dateAccordClient);
      if (!dateAccord) return res.status(400).json({ error: REFUS_DATE_ACCORD });
      const moyenAccord = texteSansControle(body.moyenAccordClient, 3, 100);
      if (!moyenAccord) return res.status(400).json({ error: REFUS_MOYEN_ACCORD });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: { ...CONTRAT_RECURRENT_INCLUDE, lignes: true } });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        if (!contrat.resiliationEffetLe || !contrat.resiliationDemandeLe) return refus(409, REFUS_AUCUNE_RESILIATION);
        const aujourdhui = await aujourdhuiSociete(tx);
        const effet = jour(contrat.resiliationEffetLe);
        if (aujourdhui > effet) return refus(409, `La date d’effet de la résiliation, le ${jourFr(effet)}, est passée : elle ne s’annule plus.`);
        const demande = jour(contrat.resiliationDemandeLe);
        if (dateAccord < demande || dateAccord > aujourdhui) return refus(400, `La date de l’accord du client est comprise entre la date de la demande, le ${jourFr(demande)}, et aujourd’hui.`);
        let periodes;
        try {
          periodes = calculerEcheancier({ ...contrat, resiliationEffetLe: null }, contrat.lignes, aujourdhui).periodes;
        } catch (error) {
          if (error instanceof EcheancierHorsLimites) return refus(422, error.message);
          throw error;
        }
        const ecart = ecartConcordance(periodes, await echeancesFigees(tx, contrat.id));
        if (ecart) {
          return refus(409, `Une facture d’échéance couvre la période raccourcie par la résiliation (ligne « ${ecart.designation} », période commençant le ${jourFr(ecart.periodeDebut)}) : annulez-la par un avoir total, ou abandonnez son brouillon, avant d’annuler la résiliation.`);
        }
        const { lignes: _lignes, ...avant } = contrat;
        const maj = await tx.contratRecurrent.update({
          where: { id: contrat.id },
          data: {
            resiliationDemandeLe: null, resiliationInitiative: null, resiliationNature: null, resiliationEffetLe: null,
            resiliationMotif: null, resiliationNoteeParId: null, resiliationNoteeLe: null,
          },
          include: CONTRAT_RECURRENT_INCLUDE,
        });
        await journaliserContratRecurrent(tx, req, 'ANNULATION_RESILIATION', contrat.id, avant, { ...maj, accordClient: { date: dateAccord, moyen: moyenAccord } }, motif);
        return { contrat: maj };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber(resultat.contrat));
    } catch (error) {
      res.status(500).json({ error: 'Annulation de la résiliation impossible.' });
    }
  });
}
