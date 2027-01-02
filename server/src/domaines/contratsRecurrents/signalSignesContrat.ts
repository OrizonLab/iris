import type { Prisma } from '@prisma/client';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';
import { identiteNormalisee } from '../documents/identite';
import { texteWinAnsi } from '../documents/gabarit';
import { decisionLieu } from '../factures/enTete';
import { SITE_FACTURATION_ORDRE } from '../factures/metier';
import { ceOuCes, SELECTION_MENTIONS_PDF, SELECTION_SOCIETE_PDF, textesImprimes, type MentionsPdf, type SocietePdf } from '../factures/signalSignesPdf';
import { listeSignes, signesDesTextes, type TexteImprime } from '../factures/signesFacturX';
import { intervalleFactureLigne, type ContratPourEcheancier } from './echeancier';
import { dernierJourFactureDeLaLigne, texteQuantiteLigne } from './facturationCalcul';
import { natureLigneFacture } from './locationMateriel';

// Signal des signes que le PDF ordinaire imprimerait « ? » sur les factures d'un contrat récurrent (réserve R-1165-1 de l'avis
// de l'expert-comptable sur #1165, commentaire 8278621704 : la facturation automatique crée et émet ses factures sans brouillon
// visible, donc sans le signal de R-1157-2). Réponse de Nelson du 01-01-2027 (21:56:55 UTC) à la carte R-1165-1 : « Signal sur
// le contrat, consigne avoir », dont l'option dit : « Un petit lot signale les signes sur l'écran du contrat récurrent ; pour
// l'avoir partiel, une consigne d'installation demande de relire ses lignes. » Cadrage : #1146, commentaires 8291944797 (v1) et
// 8292187473 (v2, après le contrôle de cohérence).
//
// Textes lus comme la création d'une facture d'échéance les copierait (facturation.ts, creerFactureEcheance) et comme le PDF les
// imprime (liste commune textesImprimes, factures/signalSignesPdf.ts) : société ; client de la fiche (raison sociale copiée à la
// création de chaque facture) et adresse du site de facturation ; désignation de chaque ligne lue, et son unité quand la
// quantité diffère de 1 (imprimée dans la désignation, texteQuantiteLigne) ; lieu des travaux et adresse de livraison quand le
// PDF les imprime (site du contrat de maintenance rattaché) ; mention de régularisation des paramètres si une ligne lue à prix
// annuel est facturée plus souvent qu'une fois par an (seul cas où l'échéancier peut régulariser) ; mentions légales et CGV de
// la version active publiée. Pas de référence du bon de commande ni de mention de l'engagement restant (la facture du passage
// automatique n'en porte pas), ni de mention d'un cas de TVA à 0 % (une ligne de contrat n'en porte pas).
// Lignes lues (C1 du contrôle du cadrage, choix par défaut, à confirmer) : celles dont un jour reste à facturer, d'après leur
// intervalle facturé (borné par la fin de facturation du contrat) et leur dernier jour facturé par une échéance non annulée,
// lu sans filtre de périmètre (comme refusClotureLigneFacturee). Aucune ligne lue : aucun signal (contrat entièrement facturé).
// Non bloquant : le passage automatique ne change pas. Sans marque « (l’émission sera refusée) » de FE-3c-3 (choix par défaut,
// à confirmer : le refus d'une période reste listé avec son motif à l'écran Contrats récurrents, et la fiche ne lit pas les
// polices du Factur-X).
export const PREFIXE_SIGNES_CONTRAT = 'Les factures de ce contrat imprimeraient « ? » à la place de ';
// Suite du signal (cadrage v2 du lot R-1168-1, #1146 c. 8295463027) : depuis la réponse de Nelson du 02-01-2027, « Corriger le
// seul texte de la ligne », la désignation et l'unité d'une ligne se corrigent sur la fiche, ligne close comprise.
export const SUITE_SIGNES_CONTRAT = 'Corrigez le texte là où il se saisit : la désignation et l’unité d’une ligne du contrat par « Corriger le texte », sur cette fiche ; le client, et le site du contrat de maintenance rattaché, sur la fiche du client ; la société, les mentions légales et la mention de régularisation dans l’administration.';
export const lieuLigneContrat = (ordre: number) => `ligne ${ordre + 1} du contrat`;

export type LigneContratTextes = { id: string; ordre: number; designation: string; quantite: unknown; unite: string | null; tauxTva: unknown; periodePrix: string; nature: string; dateDebut: Date | string; dateFin: Date | string | null };
export type ContratTextes = ContratPourEcheancier & { type: string; locationMateriel?: boolean | null; lignes: LigneContratTextes[] };
type Adresse = { adresse: string | null; complementAdresse: string | null; codePostal: string | null; ville: string | null; codePays: string | null };
export type EntreeSignesContrat = {
  contrat: ContratTextes;
  // Dernier jour facturé de chaque ligne (échéances non annulées), absent ou null si rien ne l'est.
  derniersJoursFactures: Map<string, string | null>;
  societe: SocietePdf;
  client: { raisonSociale: string; typeClient: string | null; facturation: Adresse | null; facturationId: string | null };
  siteMaintenance: (Adresse & { id: string }) | null;
  mentions: MentionsPdf;
  mentionRegularisation: string | null;
};

// Lignes dont un jour reste à facturer. Pure.
export function lignesLues(contrat: ContratTextes, derniersJoursFactures: Map<string, string | null>): LigneContratTextes[] {
  if (contrat.statut === 'ANNULE' || contrat.type === 'LOCATION') return [];
  return contrat.lignes.filter((ligne) => {
    const { debut, fin } = intervalleFactureLigne(contrat, ligne);
    if (fin === null) return true;
    if (debut > fin) return false;
    const dernier = derniersJoursFactures.get(ligne.id) ?? null;
    return dernier === null || dernier < fin;
  });
}

// Catégorie lue pour l'adresse de livraison (N8 du contrôle du cadrage, choix par défaut, à confirmer) : le site est lu dès
// qu'une ligne lue est un article, la catégorie de chaque facture dépendant des lignes facturées dans sa période. Nature de la
// ligne que la facture copierait (natureLigneFacture) : PRESTATION pour une location de matériel en propre (R-K6-1, catégorie S).
function categorieDesLignes(natures: string[]): string | null {
  if (!natures.length) return null;
  if (natures.every((nature) => nature === 'PRESTATION')) return 'S';
  return natures.every((nature) => nature === 'ARTICLE') ? 'B' : 'M';
}

// Textes imprimés par le PDF ordinaire sur une facture d'échéance du contrat, ou [] si aucune ligne n'est lue. Pure.
export function textesContrat(e: EntreeSignesContrat): TexteImprime[] {
  const lues = lignesLues(e.contrat, e.derniersJoursFactures);
  if (!lues.length) return [];
  const facturation = e.client.facturation;
  const decision = decisionLieu({
    origine: 'CONTRAT_RECURRENT', particulier: e.client.typeClient === TYPE_CLIENT_PARTICULIER, siteAffaireId: e.siteMaintenance?.id ?? null,
    adresseChantier: null, siteFacturationId: e.client.facturationId ?? null,
  });
  const site = decision.type === 'SITE' && e.siteMaintenance?.id === decision.siteId ? e.siteMaintenance : null;
  return textesImprimes({
    societe: e.societe,
    acheteur: {
      raisonSociale: e.client.raisonSociale, typeClient: e.client.typeClient, adresse: facturation?.adresse ?? null, complementAdresse: facturation?.complementAdresse ?? null,
      codePostal: facturation?.codePostal ?? null, ville: facturation?.ville ?? null, codePays: facturation?.codePays ?? null,
    },
    lignes: lues.map((ligne) => ({
      designation: ligne.designation, unite: texteQuantiteLigne(ligne) ? ligne.unite : null, tauxTva: Number(String(ligne.tauxTva)), tvaMention: null,
      regularisee: ligne.periodePrix === 'AN' && e.contrat.periodiciteFacturationMois < 12, lieu: lieuLigneContrat(ligne.ordre), lieuCasTvaZero: lieuLigneContrat(ligne.ordre),
    })),
    referenceAchat: null, mentionEngagementRestant: null, origine: 'CONTRAT_RECURRENT', categorieOperation: categorieDesLignes(lues.map((ligne) => natureLigneFacture(ligne.nature, e.contrat.locationMateriel === true))),
    lieu: {
      adresse: site?.adresse ?? null, complementAdresse: site?.complementAdresse ?? null, codePostal: site?.codePostal ?? null, ville: site?.ville ?? null,
      codePays: site?.codePays ?? null, texte: null,
    },
    mentions: e.mentions, mentionRegularisation: e.mentionRegularisation,
  });
}

// Texte du signal, ou null. Pure.
export function signalSignesContrat(e: EntreeSignesContrat): string | null {
  const signes = signesDesTextes(textesContrat(e), texteWinAnsi);
  return signes.size ? `${PREFIXE_SIGNES_CONTRAT}${ceOuCes(signes)} : ${listeSignes(signes)}. ${SUITE_SIGNES_CONTRAT}` : null;
}

// Signal de la fiche d'un contrat (GET /api/contrats-recurrents/:id, routes.ts), lu dans la transaction ou le client donnés.
export async function lireSignalSignesContrat(tx: Prisma.TransactionClient, contrat: ContratTextes & { id: string; clientId: string; contratMaintenance: { id: string } | null }): Promise<string | null> {
  const echeances = await tx.echeanceFacturee.findMany({
    where: { contratRecurrentId: contrat.id, annulee: false }, select: { contratRecurrentLigneId: true, fin: true, creditee: { select: { borneLe: true } } },
  });
  const finsParLigne = new Map<string, string[]>();
  for (const e of echeances) {
    const fin = (e.creditee ? e.creditee.borneLe : e.fin).toISOString().slice(0, 10);
    finsParLigne.set(e.contratRecurrentLigneId, [...(finsParLigne.get(e.contratRecurrentLigneId) ?? []), fin]);
  }
  const derniersJoursFactures = new Map([...finsParLigne].map(([id, fins]) => [id, dernierJourFactureDeLaLigne(fins)]));
  if (!lignesLues(contrat, derniersJoursFactures).length) return null;
  const client = await tx.client.findUnique({
    where: { id: contrat.clientId },
    select: { raisonSociale: true, typeClient: true, sites: { orderBy: SITE_FACTURATION_ORDRE, take: 1, select: { id: true, adresse: true, complementAdresse: true, codePostal: true, ville: true, codePays: true } } },
  });
  if (!client) return null;
  const maintenance = contrat.contratMaintenance
    ? await tx.contratMaintenance.findUnique({ where: { id: contrat.contratMaintenance.id }, select: { site: { select: { id: true, adresse: true, complementAdresse: true, codePostal: true, ville: true, codePays: true } } } })
    : null;
  const societeLue = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: SELECTION_SOCIETE_PDF });
  const mentions = await tx.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: SELECTION_MENTIONS_PDF });
  const parametres = await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { mentionRegularisation: true } });
  const facturation = client.sites[0] ?? null;
  return signalSignesContrat({
    contrat, derniersJoursFactures, societe: societeLue ? identiteNormalisee(societeLue) : null,
    client: { raisonSociale: client.raisonSociale, typeClient: client.typeClient, facturation, facturationId: facturation?.id ?? null },
    siteMaintenance: maintenance?.site ?? null, mentions, mentionRegularisation: parametres?.mentionRegularisation ?? null,
  });
}
