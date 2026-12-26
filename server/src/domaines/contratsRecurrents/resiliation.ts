import type { Express } from 'express';
import type { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber } from '../../commun/montants';
import { ajouterJoursCivils, dateIsoStricte, dateSeuleEnJourCivil } from '../../commun/dates';
import { motifContratValide, verrouillerContratMaintenance } from '../contrats/metier';
import { CONTRAT_RECURRENT_INCLUDE, aujourdhuiSociete, journaliserContratRecurrent, texteSansControle, verrouillerContratRecurrent } from './metier';
import { EcheancierHorsLimites, calculerEcheancier, finEngagement } from './echeancier';
import { AVERTISSEMENT_JUSQU_AU_TERME_ARTICLE, EngagementRestantRefuse, avertissementJusquAuTerme, termeEngagementRestant } from './engagementRestantCalcul';
import { factureEngagementRestantExistante } from './engagementRestant';
import { ecartConcordance, jourFr } from './facturationCalcul';
import { echeancesFigees } from './facturation';
import { facturesVisibles } from '../factures/droits';
import { dateEffetAuPlusTot } from './preavis';
import { avertissementResiliationInformation, envoisPourStatut } from './reconduction';
import { REFUS_ENVOI_APRES_RECEPTION, avertissementCanal, lireCanalResiliation } from './canalResiliation';
import { REFUS_RESILIATION_LOCATION, estLocation } from './location';

// Résiliation d'un contrat récurrent (lot K-3a-2a ; issue #995). Réponses de Nelson du 22-12-2026 (cartes de K-3) : « Oui,
// motifs légaux compris », « Au jour près », « Oui, la date d'effet arrête tout », « Avant l'effet, accord noté », « À la
// main », « Non, prix gelé à la résiliation », « Non, Iris avertit seulement ». La résiliation est notée sur le contrat (sept
// colonnes, CHECK et déclencheurs en base) ; sa date d'effet, dernier jour du service inclus, borne toute la facturation
// (echeancier.ts, finFacturationContrat) ; elle s'annule avant son effet, avec l'accord du client noté. Mêmes droits que le
// registre (administration et assistante technique, en session). « Jusqu'au terme » (lot K-3a-3a ; réponses de Nelson du
// 23-12-2026, « Une facture unique à la date d'effet » et « Aussi pendant une reconduction ») : choix de la saisie, pour une
// résiliation ordinaire du client dont le régime est « Non » exprès, ni particulier ni entité publique (RC-1 de l'avis de
// l'expert-comptable sur le cadrage) ; le terme (engagementRestantCalcul.ts) est noté avec la résiliation ; la facture unique se
// crée à partir de la date d'effet (engagementRestant.ts).
// La « demande » (dateDemande, colonne resiliationDemandeLe) est la date de réception de la résiliation par l'autre partie : la
// société pour une demande du client, le client pour une résiliation de la société (R-1000-4 de l'avis de l'expert-comptable
// du 23-12-2026). Lectures retenues et choix par défaut, à confirmer (corps de la PR) : date d'effet au plus tôt la veille
// du même jour, préavis mois après la réception, le jour ramené au dernier jour d'un mois plus court (preavis.ts ; réponse de
// Nelson du 23-12-2026, « La veille du même jour »), le jour de la réception sans préavis ou pour un motif légal ; rétractation : date d'effet entre la
// veille du début (rien n'est dû) et le jour de la réception (R-1000-2) ; défaut d'information réservé à un client consommateur
// ou non-professionnel (régime « Oui », ou client particulier), seulement après la reconduction tacite (L215-1) ; rétractation
// admise pour tout client, avec un avertissement pour un professionnel (L221-3, R-1000-1) ; réception au plus tard
// aujourd'hui ; accord du client daté entre la réception et aujourd'hui. Période d'un abonnement payé d'avance avec
// remise coupée par la date d'effet : facturée au prorata, remise comprise au même taux (calcul de l'échéancier, Q4 A et Q7 A),
// pour une résiliation ordinaire (réponse de Nelson du 23-12-2026 à 06:48:25 UTC, carte « Comment facturer une période
// remisée coupée par une résiliation ? », « Remise au prorata, même taux » ; question qu'il s'était réservée le 05-12-2026)
// comme pour un motif légal (relecture de l'avis de l'expert-comptable du 23-12-2026, R-1000-8 : F33991, F10485).

export const INITIATIVES_RESILIATION = ['CLIENT', 'SOCIETE'] as const;
export const NATURES_RESILIATION = ['ORDINAIRE', 'DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'] as const;

export const MOTIF_OBLIGATOIRE = 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.';
export const REFUS_INTROUVABLE = 'Contrat récurrent introuvable.';
export const REFUS_TERMINAL = 'Un contrat récurrent terminé ou annulé ne se modifie plus.';
const REFUS_DATE_DEMANDE = 'La date de réception de la résiliation doit être valide au format JJ-MM-AAAA.';
const REFUS_DATE_EFFET = 'La date d’effet (dernier jour du service, inclus) doit être valide au format JJ-MM-AAAA.';
const REFUS_INITIATIVE = 'Indiquez l’initiative de la résiliation : le client ou la société.';
const REFUS_NATURE = 'Indiquez la nature de la résiliation : ordinaire, avec le préavis du contrat, ou un motif légal (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat).';
const REFUS_JUSQU_AU_TERME = 'Indiquez si l’engagement restant est facturé jusqu’au terme (oui ou non).';
const REFUS_JUSQU_AU_TERME_NATURE = 'La facturation jusqu’au terme ne vaut que pour une résiliation ordinaire à l’initiative du client.';
const REFUS_JUSQU_AU_TERME_PARTICULIER = 'La facturation jusqu’au terme est réservée à un client professionnel : elle ne vaut pas pour un particulier.';
const REFUS_JUSQU_AU_TERME_ENTITE_PUBLIQUE = 'La facturation jusqu’au terme ne vaut pas pour une entité publique : la résiliation d’un marché public suit ses propres règles.';
// RC-1 a de l'avis de l'expert-comptable (texte repris tel quel).
const REFUS_JUSQU_AU_TERME_REGIME_VIDE = 'Renseignez le régime du client (consommateur ou non-professionnel) avant de facturer jusqu’au terme.';
const REFUS_JUSQU_AU_TERME_CONSOMMATEUR = 'La facturation jusqu’au terme est réservée à un client professionnel : le régime du contrat est « consommateur ou non-professionnel ».';
const REFUS_DEJA_NOTEE = 'Une résiliation est déjà notée sur ce contrat : annulez-la avant d’en noter une autre.';
const REFUS_DEMANDE_FUTURE = 'La date de réception de la résiliation ne peut pas être future.';
const REFUS_MOTIF_LEGAL_SOCIETE = 'Ces motifs (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat) se notent à l’initiative du client. Pour une résiliation par la société, choisissez « ordinaire ».';
const REFUS_MOTIF_CONSOMMATEUR = 'Le défaut d’information avant reconduction (art. L215-1 du code de la consommation) ne vaut que pour un client consommateur ou non-professionnel.';
const AVERTISSEMENT_RETRACTATION_PROFESSIONNEL = 'Un client professionnel ne peut se rétracter que s’il emploie cinq salariés au plus, pour un contrat conclu hors de votre établissement dont l’objet n’entre pas dans son activité principale (art. L221-3 du code de la consommation). Vérifiez ces conditions.';
const REFUS_PREAVIS_NON_RENSEIGNE = 'Le préavis du contrat n’est pas renseigné : renseignez-le avant de noter une résiliation ordinaire.';
export const REFUS_AUCUNE_RESILIATION = 'Aucune résiliation n’est notée sur ce contrat.';
const REFUS_MOYEN_ACCORD = 'Indiquez le moyen de l’accord du client (de 3 à 100 caractères, sans caractère de contrôle), par exemple « courriel du client ».';
const REFUS_DATE_ACCORD = 'La date de l’accord du client doit être valide au format JJ-MM-AAAA.';

export const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
// Jour saisi (JJ-MM-AAAA, AAAA-MM-JJ ou date-heure ISO, lue au jour écrit), rendu en AAAA-MM-JJ pour les comparaisons.
const jourSaisi = (valeur: unknown): string | null => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
export type Refus = { statut: number; message: string };
const refus = (statut: number, message: string): { refus: Refus } => ({ refus: { statut, message } });

// Date d'effet au plus tôt : preavis.ts (commune à la résiliation et à la date limite de non-reconduction, K-3b-2).
export { dateEffetAuPlusTot };

// Règles de la date d'effet, communes à la saisie et à la correction (lot K-3a-4, C5 du cadrage : mêmes règles, appliquées à la
// réception, à l'initiative et à la nature notées). Rend le refus (400), ou null.
export function refusDateEffet(
  contrat: { dateDebut: Date | string; dureeEngagementMois: number | null; reconductionTacite: boolean | null; preavisMois: number | null },
  nature: string, dateDemande: string, dateEffet: string,
): Refus | null {
  const debut = jour(contrat.dateDebut);
  const finEng = finEngagement(debut, contrat.dureeEngagementMois);
  const veilleDebut = ajouterJoursCivils(debut, -1);
  if (nature === 'RETRACTATION') {
    // R-1000-2 : sans demande expresse d'exécution anticipée recueillie, rien n'est dû (effet la veille du début) ; sinon,
    // l'effet est au plus tard le jour de la réception de la rétractation. Reçue avant le début du contrat : la veille du début.
    if (dateDemande < veilleDebut) {
      if (dateEffet !== veilleDebut) return { statut: 400, message: `Rétractation reçue avant le début du contrat : la date d’effet est la veille du début, le ${jourFr(veilleDebut)} (rien n’est dû).` };
    } else if (dateEffet > dateDemande) {
      return { statut: 400, message: `La date d’effet d’une rétractation est au plus tard le jour de sa réception, le ${jourFr(dateDemande)} (la veille du début du contrat si rien n’est dû).` };
    }
  } else {
    const auPlusTot = dateEffetAuPlusTot(dateDemande, nature, contrat.preavisMois ?? 0);
    if (dateEffet < auPlusTot) {
      const raison = nature === 'ORDINAIRE' && (contrat.preavisMois ?? 0) > 0 ? `veille du même jour, ${contrat.preavisMois} mois après la réception de la résiliation` : 'le jour de la réception de la résiliation';
      return { statut: 400, message: `La date d’effet est au plus tôt le ${jourFr(auPlusTot)} (${raison}).` };
    }
  }
  if (dateEffet < veilleDebut) return { statut: 400, message: `La date d’effet est au plus tôt la veille de la date de début du contrat, le ${jourFr(veilleDebut)}.` };
  if (contrat.reconductionTacite === false && finEng && dateEffet > finEng) {
    return { statut: 400, message: `Le contrat s’arrête déjà le ${jourFr(finEng)}, à la fin de son engagement sans reconduction tacite : la date d’effet ne peut pas être plus tardive.` };
  }
  return null;
}

// Avertissements qui dépendent de la date d'effet, communs à la saisie et à la correction (lot K-3a-4, N8 du contrôle du
// cadrage) : périodes déjà facturées au-delà de la date d'effet (ou du terme, avec la facturation jusqu'au terme), facturation
// jusqu'au terme et ligne d'article.
export async function avertissementsDeLaDateEffet(tx: Prisma.TransactionClient, contratId: string, dateEffet: string, termeJusquAuTerme: { terme: string; reconduite: boolean } | null): Promise<string[]> {
  const avertissements: string[] = [];
  // Avec la facturation jusqu'au terme, une période facturée au-delà de la date d'effet mais au plus tard au terme reste due
  // (§ 2.1 de l'avis) : seule la part après le terme se crédite ; un brouillon qui couvre un jour après la date d'effet
  // s'abandonne toujours (son émission est refusée).
  const borne = termeJusquAuTerme ? termeJusquAuTerme.terme : dateEffet;
  const auDela = await tx.echeanceFacturee.findMany({
    where: { contratRecurrentId: contratId, annulee: false, OR: [{ fin: { gt: enDate(borne) } }, { fin: { gt: enDate(dateEffet) }, facture: { statut: 'BROUILLON' } }] },
    select: { periodeDebut: true }, distinct: ['periodeDebut'],
  });
  // Part au-delà de la date d'effet (lot K-3a-2b) : elle se crédite par l'avoir de résiliation à partir de la date d'effet ;
  // un brouillon s'abandonne (textes : choix par défaut, à confirmer).
  if (termeJusquAuTerme && auDela.length) {
    // Facturation jusqu'au terme : la part qui suit le terme se crédite ; un brouillon s'abandonne (choix par défaut, à confirmer).
    const nombre = auDela.length === 1 ? 'Une période est déjà facturée' : `${auDela.length} périodes sont déjà facturées`;
    avertissements.push(`${nombre} au-delà du terme de l’engagement (${jourFr(borne)}) ou en brouillon au-delà de la date d’effet : à partir du ${jourFr(dateEffet)}, créditez la part qui suit le terme depuis la fiche du contrat (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne avant la facture de l’engagement restant.`);
  } else if (auDela.length === 1) {
    avertissements.push(`Une période est déjà facturée au-delà de la date d’effet : à partir du ${jourFr(dateEffet)}, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez son brouillon puis facturez la période raccourcie.`);
  } else if (auDela.length > 1) {
    avertissements.push(`${auDela.length} périodes sont déjà facturées au-delà de la date d’effet : à partir du ${jourFr(dateEffet)}, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez leurs brouillons puis facturez les périodes raccourcies.`);
  }
  if (termeJusquAuTerme) {
    avertissements.push(avertissementJusquAuTerme(termeJusquAuTerme.terme, termeJusquAuTerme.reconduite));
    // Location de matériel en propre (lot K-6c) : la facture de l'engagement restant naît en prestation de services (lignes
    // PRESTATION, R-K6-1), sans livraison de biens : l'avertissement de la ligne d'article ne la concerne pas.
    const location = await tx.contratRecurrent.findUnique({ where: { id: contratId }, select: { locationMateriel: true } });
    if (!location?.locationMateriel && await tx.contratRecurrentLigne.count({ where: { contratRecurrentId: contratId, nature: 'ARTICLE' } }) > 0) avertissements.push(AVERTISSEMENT_JUSQU_AU_TERME_ARTICLE);
  }
  return avertissements;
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
  // Noter une résiliation : contrat actif sans résiliation notée, à tout moment, même après une facture. Corps : dateDemande,
  // initiative, nature, dateEffet, jusquAuTerme?, motif, canal (lot K-3b-3), canalPrecision (canal « autre »), dateEnvoi?.
  // Refus : saisie invalide (400), contrat introuvable (404), contrat terminé ou annulé, résiliation déjà notée, préavis non renseigné (409). Réponse :
  // le contrat, avec ses avertissements (contrat de maintenance rattaché, périodes déjà facturées au-delà de la date d'effet,
  // résiliation par la société d'un contrat de consommateur sans préavis, ou par un moyen qui ne prouve pas la réception).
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
      if (![undefined, null, true, false].includes(body.jusquAuTerme as boolean | null | undefined)) return res.status(400).json({ error: REFUS_JUSQU_AU_TERME });
      const jusquAuTerme = body.jusquAuTerme === true;
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      if (initiative === 'SOCIETE' && nature !== 'ORDINAIRE') return res.status(400).json({ error: REFUS_MOTIF_LEGAL_SOCIETE });
      if (jusquAuTerme && (initiative !== 'CLIENT' || nature !== 'ORDINAIRE')) return res.status(400).json({ error: REFUS_JUSQU_AU_TERME_NATURE });
      // Canal, sa précision et date d'envoi facultative (lot K-3b-3) ; l'envoi ne suit pas la réception.
      const canal = lireCanalResiliation(body);
      if ('refus' in canal) return res.status(400).json({ error: canal.refus });
      if (canal.dateEnvoi && canal.dateEnvoi > dateDemande) return res.status(400).json({ error: REFUS_ENVOI_APRES_RECEPTION });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, include: CONTRAT_RECURRENT_INCLUDE });
        if (!contrat) return refus(404, REFUS_INTROUVABLE);
        if (contrat.statut !== 'ACTIF') return refus(409, REFUS_TERMINAL);
        // Location financée (lot K-6a) : pas de résiliation notée, sa fin se règle avec le financeur (même garde en base).
        if (estLocation(contrat)) return refus(409, REFUS_RESILIATION_LOCATION);
        if (contrat.resiliationEffetLe) return refus(409, REFUS_DEJA_NOTEE);
        const aujourdhui = await aujourdhuiSociete(tx);
        if (dateDemande > aujourdhui) return refus(400, REFUS_DEMANDE_FUTURE);
        const { typeClient } = await tx.client.findUniqueOrThrow({ where: { id: contrat.clientId }, select: { typeClient: true } });
        const consommateur = contrat.regimeConsommateur === true || typeClient === 'PARTICULIER';
        if (nature === 'DEFAUT_INFORMATION' && !consommateur) return refus(400, REFUS_MOTIF_CONSOMMATEUR);
        const debut = jour(contrat.dateDebut);
        const finEng = finEngagement(debut, contrat.dureeEngagementMois);
        if (nature === 'DEFAUT_INFORMATION') {
          // L215-1 : la résiliation à tout moment ne vaut qu'à compter de la date de reconduction.
          if (contrat.reconductionTacite !== true || !finEng) return refus(400, 'Le défaut d’information avant reconduction (art. L215-1 du code de la consommation) ne vaut que pour un contrat à reconduction tacite.');
          if (dateDemande <= finEng) return refus(400, `Le défaut d’information avant reconduction (art. L215-1 du code de la consommation) ne vaut qu’à compter de la reconduction tacite du contrat, après le ${jourFr(finEng)}.`);
        }
        if (nature === 'ORDINAIRE' && contrat.preavisMois === null) return refus(409, REFUS_PREAVIS_NON_RENSEIGNE);
        const refusDate = refusDateEffet(contrat, nature, dateDemande, dateEffet);
        if (refusDate) return { refus: refusDate };
        // Facturation jusqu'au terme (RC-1 a et b de l'avis) : professionnel exprès ; terme calculé (refus du calcul : 400 ou 409).
        let termeJusquAuTerme: { terme: string; reconduite: boolean } | null = null;
        if (jusquAuTerme) {
          if (typeClient === 'PARTICULIER') return refus(400, REFUS_JUSQU_AU_TERME_PARTICULIER);
          if (typeClient === 'ENTITE_PUBLIQUE') return refus(400, REFUS_JUSQU_AU_TERME_ENTITE_PUBLIQUE);
          if (contrat.regimeConsommateur === null) return refus(400, REFUS_JUSQU_AU_TERME_REGIME_VIDE);
          if (contrat.regimeConsommateur === true) return refus(400, REFUS_JUSQU_AU_TERME_CONSOMMATEUR);
          try {
            termeJusquAuTerme = termeEngagementRestant(contrat, dateEffet);
          } catch (error) {
            if (error instanceof EngagementRestantRefuse) return refus(error.statut, error.message);
            throw error;
          }
        }
        const maj = await tx.contratRecurrent.update({
          where: { id: contrat.id },
          data: {
            resiliationDemandeLe: enDate(dateDemande), resiliationInitiative: initiative, resiliationNature: nature, resiliationEffetLe: enDate(dateEffet),
            resiliationMotif: motif, resiliationNoteeParId: req.user!.id, resiliationNoteeLe: new Date(),
            resiliationJusquAuTerme: jusquAuTerme, resiliationTermeLe: termeJusquAuTerme ? enDate(termeJusquAuTerme.terme) : null,
            resiliationCanal: canal.canal, resiliationCanalPrecision: canal.precision, resiliationEnvoyeeLe: canal.dateEnvoi ? enDate(canal.dateEnvoi) : null,
          },
          include: CONTRAT_RECURRENT_INCLUDE,
        });
        await journaliserContratRecurrent(tx, req, 'RESILIATION', contrat.id, contrat, maj, motif);
        const avertissements: string[] = [];
        const maintenance = await avertissementMaintenance(tx, contrat.contratMaintenance);
        if (maintenance) avertissements.push(maintenance);
        avertissements.push(...await avertissementsDeLaDateEffet(tx, contrat.id, dateEffet, termeJusquAuTerme));
        if (nature === 'RETRACTATION' && !consommateur) avertissements.push(AVERTISSEMENT_RETRACTATION_PROFESSIONNEL);
        const sansPreuve = avertissementCanal(initiative, canal.canal);
        if (sansPreuve) avertissements.push(sansPreuve);
        // Information avant reconduction (lot K-3b-2 ; N-K3b2-1 de l'avis de l'expert-comptable du 23-12-2026, texte T-N1).
        const information = avertissementResiliationInformation({ ...contrat, client: { typeClient } }, nature, dateDemande, await envoisPourStatut(tx, contrat.id));
        if (information) avertissements.push(information);
        // R212-2, 4°, et R212-5 (avis de l'expert-comptable, R-K3-5 et R-1000-7, sources lues) : avertissement seul, choix par
        // défaut, à confirmer.
        if (initiative === 'SOCIETE' && consommateur && (contrat.preavisMois ?? 0) === 0) {
          avertissements.push('La société résilie sans préavis un contrat de consommateur ou de non-professionnel : la clause qui permet au professionnel de résilier sans préavis d’une durée raisonnable est présumée abusive, sauf preuve contraire (code de la consommation, art. R212-2, 4°, et R212-5). Vérifiez votre contrat avec votre conseil.');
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
        // Part après la date d'effet déjà créditée (lot K-3a-2b) : la période raccourcie resterait sous-facturée ; garde en base
        // aussi (garder_resiliation_creditee). Numéro de l'avoir omis hors du périmètre du lecteur (choix par défaut, à confirmer).
        const creditee = await tx.echeanceCreditee.findFirst({
          where: { echeanceFacturee: { contratRecurrentId: contrat.id } }, orderBy: { createdAt: 'asc' },
          select: { avoirId: true, avoir: { select: { numero: true } } },
        });
        if (creditee) {
          const lisible = creditee.avoirId !== null && (await tx.facture.count({ where: { AND: [{ id: creditee.avoirId }, facturesVisibles(req.user?.role)] } })) > 0;
          return refus(409, creditee.avoirId === null
            ? 'Une période de ce contrat est notée créditée après la date d’effet : la résiliation ne s’annule plus.'
            : `Une période de ce contrat a été créditée par ${lisible ? `l’avoir n° ${creditee.avoir?.numero}` : 'un avoir'} après la date d’effet : la résiliation ne s’annule plus.`);
        }
        // Engagement restant facturé (lot K-3a-3a ; brouillon et facture annulée compris) : la résiliation ne s'annule plus (B3 du
        // contrôle du cadrage ; garde en base aussi). Numéro omis hors du périmètre du lecteur, comme l'avoir ci-dessus.
        const engagement = await factureEngagementRestantExistante(tx, contrat.id);
        if (engagement) {
          const lisible = engagement.numero !== null && (await tx.facture.count({ where: { AND: [{ id: engagement.id }, facturesVisibles(req.user?.role)] } })) > 0;
          return refus(409, `L’engagement restant de cette résiliation est facturé par ${lisible ? `la facture n° ${engagement.numero}` : 'une facture'} : la résiliation ne s’annule plus.`);
        }
        const demande = jour(contrat.resiliationDemandeLe);
        if (dateAccord < demande || dateAccord > aujourdhui) return refus(400, `La date de l’accord du client est comprise entre la date de réception de la résiliation, le ${jourFr(demande)}, et aujourd’hui.`);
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
            resiliationMotif: null, resiliationNoteeParId: null, resiliationNoteeLe: null, resiliationJusquAuTerme: false, resiliationTermeLe: null,
            resiliationCorrigeeLe: null, resiliationCorrigeeParId: null, resiliationCanal: null, resiliationCanalPrecision: null, resiliationEnvoyeeLe: null,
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
