import type { Prisma } from '@prisma/client';
import { identiteNormalisee } from '../documents/identite';
import { texteWinAnsi } from '../documents/gabarit';
import { dansLeCircuit } from './controleFactureElectronique';
import { adresseLivraisonImprimee, indemniteImprimee, lieuDesTravauxImprime } from './enTete';
import type { ModeleCanonique, SourcePiece } from './modeleCanonique';
import { avecSignalFactureElectronique, controleFactureElectroniqueActive, prefigurerBrouillonsAvecSources, signalFactureElectronique, SUFFIXE_REFUS } from './signalFactureElectronique';
import { listeSignes, signesDesTextes, signesNonImprimes, type TexteImprime } from './signesFacturX';

// Signal des signes que le PDF ordinaire imprime « ? » (réserve R-1157-2 de l'avis de l'expert-comptable sur #1157,
// commentaire 8266678871). Réponse de Nelson du 01-01-2027 (08:25:37 UTC) à la carte R-1157-2 : « Signaler sur le brouillon »,
// dont l'option dit : « Le brouillon de toute facture signale ces signes et propose le remplacement (m², Ø), sans bloquer
// l'émission. » Cadrage : #1146, commentaires 8277374293 (v1) et 8277580210 (v2, après le contrôle de cohérence).
//
// Les polices standard du PDF ordinaire sont WinAnsi : texteWinAnsi (documents/gabarit.ts) y remplace par « ? » un signe qu'il
// ne sait ni encoder ni ramener à sa lettre de base (⌀, ℃, ㎡, Ω, ₂, Ł, émoji). Le signal relève ces signes dans les textes
// qu'impriment rendreDocumentFacturePdf (./pdf.ts) et ouvrirDocumentPdf (documents/gabarit.ts), avec leurs conditions, lus
// comme l'émission les copierait (préfiguration des brouillons, ./signalFactureElectronique.ts). Ne sont pas lus les textes
// écrits par Iris (libellés, dates, montants, période, catégorie) ni les formats contrôlés (SIREN, numéro de TVA, SIRET), qui
// ne peuvent porter ces signes, ni BT-34, BT-49 et BT-120, que le PDF ordinaire n'imprime pas (C2 du contrôle du cadrage).
// Non bloquant : rien n'est refusé ; le signal n'entre pas dans ceux qui bloquent la facturation automatique (C5, choix par
// défaut, à confirmer ; contratsRecurrents/facturationAutomatique.ts, signalDuBrouillon). Un avoir naît émis : pas de brouillon,
// pas de signal (C4).
//
// Alignement sur FE-3c-3 (C3, choix par défaut, à confirmer) : pour un brouillon « B2B France », réglage du contrôle activé,
// un signe que relèverait le refus de FE-3c-3 (mêmes textes : modèle canonique et libellés d'unité ; même normaliseur, celui
// du Factur-X) est marqué « (l’émission sera refusée) ». Un signe du pied, du téléphone, de l'e-mail, du site web, du champ
// « mentions » ou des CGV de la version, ou de la mention d'un cas de TVA à 0 %, hors du modèle, n'est jamais marqué ; ceux des
// pénalités, de l'escompte et de l'indemnité (notes PMD, AAB et PMT du modèle) le sont. Le Factur-X dessine tout ce que dessine
// WinAnsi, mais le refus juge aussi des textes que le PDF ordinaire n'imprime pas (motif d'exonération BT-120, lieu d'une
// prestation de services) : un tel signe est nommé dans une seconde phrase, marquée de même, pour qu'aucun refus ne survienne
// sans avertissement (remarque du rédacteur des tests ; cadrage v2, complément du 01-01-2027).
export const PREFIXE_SIGNES_PDF = 'Le PDF de la facture imprimera « ? » à la place de ';
export const PREFIXE_SIGNES_FACTUR_X = 'Le Factur-X n’imprimerait pas ';
export const SUITE_SIGNES_PDF = 'Corrigez le texte là où il se saisit ; sur un brouillon, la désignation d’une ligne, la raison sociale du client et la mention de l’engagement restant, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.';

export const LIEU_SOCIETE = 'société';
export const LIEU_CLIENT = 'client';
export const LIEU_REFERENCE = 'référence du bon de commande';
export const LIEU_ENGAGEMENT = 'mention de l’engagement restant';
export const LIEU_LIEU_TRAVAUX = 'lieu des travaux';
export const LIEU_LIVRAISON = 'adresse de livraison';
export const LIEU_MENTIONS = 'mentions légales et CGV';
export const LIEU_REGULARISATION = 'mention de régularisation (paramètres)';
export const lieuLigne = (ordre: number) => `ligne ${ordre + 1}`;
export const lieuCasTvaZero = (ordre: number) => `cas de TVA à 0 % (ligne ${ordre + 1})`;

// Textes de la pièce lus pour le signal, hors de la préfiguration (qui donne la société, le client, le lieu et la catégorie).
export type LignePdf = { ordre: number; designation: string; unite: string | null; tauxTva: number; tvaMention: string | null; regularisee: boolean };
export type SocietePdf = ReturnType<typeof identiteNormalisee> | null;
export type MentionsPdf = { mentions: string; cgv: string; penalites: string; escompte: string | null; indemniteForfaitaire: string | null } | null;
export type EntreeSignesPdf = {
  source: SourcePiece;
  modele: ModeleCanonique;
  societe: SocietePdf;
  lignes: LignePdf[];
  mentionEngagementRestant: string | null;
  mentions: MentionsPdf;
  mentionRegularisation: string | null;
  controleActive: boolean;
};

const texteNonVide = (texte: string | null | undefined, lieu: string): TexteImprime[] => (texte ? [{ texte, lieu }] : []);

// Textes d'une pièce que lit le signal, hors de sa source : commun au brouillon (textesPdfOrdinaire, ci-dessous) et au contrat
// récurrent (contratsRecurrents/signalSignesContrat.ts, réserve R-1165-1), qui nomme ses lignes autrement (N12 du contrôle du
// cadrage de R-1165-1 : une seule liste des textes imprimés).
export type LigneTextes = { designation: string; unite: string | null; tauxTva: number; tvaMention: string | null; regularisee: boolean; lieu: string; lieuCasTvaZero: string };
export type PieceTextes = {
  societe: SocietePdf;
  acheteur: { raisonSociale: string | null; adresse: string | null; complementAdresse: string | null; codePostal: string | null; ville: string | null; codePays: string | null; typeClient: string | null };
  lignes: LigneTextes[];
  referenceAchat: string | null;
  mentionEngagementRestant: string | null;
  origine: string | null;
  categorieOperation: string | null;
  lieu: { adresse: string | null; complementAdresse: string | null; codePostal: string | null; ville: string | null; codePays: string | null; texte: string | null };
  mentions: MentionsPdf;
  mentionRegularisation: string | null;
};

// Textes imprimés par le PDF ordinaire, dans l'ordre de l'impression (pied de page de la société en dernier).
export function textesImprimes(p: PieceTextes): TexteImprime[] {
  const { societe } = p;
  const societeEnTete = societe ? [
    ...texteNonVide(societe.raisonSociale, LIEU_SOCIETE),
    ...texteNonVide(societe.nomCommercial && societe.nomCommercial !== societe.raisonSociale ? societe.nomCommercial : null, LIEU_SOCIETE),
    ...texteNonVide(societe.adresse, LIEU_SOCIETE), ...texteNonVide(societe.codePostal, LIEU_SOCIETE), ...texteNonVide(societe.ville, LIEU_SOCIETE),
    ...texteNonVide(societe.telephone, LIEU_SOCIETE), ...texteNonVide(societe.email, LIEU_SOCIETE), ...texteNonVide(societe.siteWeb, LIEU_SOCIETE),
  ] : [];
  const a = p.acheteur;
  const client = [a.raisonSociale, a.adresse, a.complementAdresse, a.codePostal, a.ville].flatMap((texte) => texteNonVide(texte, LIEU_CLIENT));
  const lignes = p.lignes.flatMap((l) => [
    ...texteNonVide(l.designation, l.lieu),
    ...texteNonVide(l.unite, l.lieu),
    ...(l.tauxTva === 0 ? texteNonVide(l.tvaMention, l.lieuCasTvaZero) : []),
    ...(l.regularisee ? texteNonVide(p.mentionRegularisation, LIEU_REGULARISATION) : []),
  ]);
  // Lieu des travaux et adresse de livraison dans les seuls cas où le PDF les imprime, par ses fonctions (./enTete.ts) : le
  // lieu est celui que l'émission copierait (copiesLieuExecution), comparé à l'adresse du site de facturation.
  const copies = {
    origine: p.origine, clientTypeClient: a.typeClient, categorieOperation: p.categorieOperation,
    lieuExecutionAdresse: p.lieu.adresse, lieuExecutionComplementAdresse: p.lieu.complementAdresse, lieuExecutionCodePostal: p.lieu.codePostal,
    lieuExecutionVille: p.lieu.ville, lieuExecutionCodePays: p.lieu.codePays, lieuExecutionTexte: p.lieu.texte,
    clientSiteAdresse: a.adresse, clientSiteComplementAdresse: a.complementAdresse, clientSiteCodePostal: a.codePostal, clientSiteVille: a.ville, clientSiteCodePays: a.codePays,
  };
  const enTete = [
    ...texteNonVide(p.referenceAchat, LIEU_REFERENCE),
    ...texteNonVide(p.mentionEngagementRestant, LIEU_ENGAGEMENT),
    ...lieuDesTravauxImprime(copies).map((texte) => ({ texte, lieu: LIEU_LIEU_TRAVAUX })),
    ...adresseLivraisonImprimee(copies).map((texte) => ({ texte, lieu: LIEU_LIVRAISON })),
  ];
  const m = p.mentions;
  const mentions = m ? [
    ...texteNonVide(m.mentions, LIEU_MENTIONS), ...texteNonVide(m.cgv, LIEU_MENTIONS), ...texteNonVide(m.penalites, LIEU_MENTIONS),
    ...texteNonVide(m.escompte, LIEU_MENTIONS), ...texteNonVide(indemniteImprimee({ clientTypeClient: a.typeClient }, m.indemniteForfaitaire), LIEU_MENTIONS),
  ] : [];
  const pied = societe ? texteNonVide(societe.piedDocument, LIEU_SOCIETE) : [];
  return [...societeEnTete, ...client, ...lignes, ...enTete, ...mentions, ...pied];
}

// Textes imprimés par le PDF ordinaire pour un brouillon, lus comme l'émission les copierait.
export function textesPdfOrdinaire(e: EntreeSignesPdf): TexteImprime[] {
  const { source } = e;
  return textesImprimes({
    societe: e.societe, acheteur: source.acheteur,
    lignes: e.lignes.map((l) => ({ ...l, lieu: lieuLigne(l.ordre), lieuCasTvaZero: lieuCasTvaZero(l.ordre) })),
    referenceAchat: source.referenceAchat, mentionEngagementRestant: e.mentionEngagementRestant,
    origine: source.origine, categorieOperation: source.categorieOperation, lieu: source.lieu,
    mentions: e.mentions, mentionRegularisation: e.mentionRegularisation,
  });
}

// Texte du signal, ou null. Pure : testée sans base.
export const ceOuCes = (signes: Map<string, string[]>) => (signes.size > 1 ? 'ces signes' : 'ce signe');
// `memo` : relevé des textes déjà parcourus par le normaliseur du PDF ordinaire (signesDesTextes), partagé par les brouillons
// d'une même liste.
export function signalSignesPdf(e: EntreeSignesPdf, memo?: Map<string, string[]>): string | null {
  const signes = signesDesTextes(textesPdfOrdinaire(e), texteWinAnsi, memo);
  const refuses = e.controleActive && dansLeCircuit(e.modele)
    ? signesNonImprimes(e.modele, e.lignes.flatMap((l) => texteNonVide(l.unite, lieuLigne(l.ordre))))
    : new Map<string, string[]>();
  const refusesSeuls = new Map([...refuses].filter(([signe]) => !signes.has(signe)));
  const phrases: string[] = [];
  if (signes.size) phrases.push(`${PREFIXE_SIGNES_PDF}${ceOuCes(signes)} : ${listeSignes(signes, (signe) => (refuses.has(signe) ? SUFFIXE_REFUS : ''))}.`);
  if (refusesSeuls.size) phrases.push(`${PREFIXE_SIGNES_FACTUR_X}${ceOuCes(refusesSeuls)} : ${listeSignes(refusesSeuls, () => SUFFIXE_REFUS)}.`);
  return phrases.length ? `${phrases.join(' ')} ${SUITE_SIGNES_PDF}` : null;
}

// --- Lectures groupées pour les brouillons d'une liste ---
const SELECTION_TEXTES = {
  id: true, mentionEngagementRestant: true,
  lignes: { orderBy: { ordre: 'asc' }, select: { ordre: true, designation: true, unite: true, tauxTva: true, casTvaZeroId: true, echeanceFacturee: { select: { regularisation: true } } } },
} satisfies Prisma.FactureSelect;
export const SELECTION_SOCIETE_PDF = {
  raisonSociale: true, nomCommercial: true, siret: true, tvaIntra: true, adresse: true, codePostal: true, ville: true, codePays: true,
  telephone: true, email: true, siteWeb: true, piedFacture: true, couleurPrimaire: true, logoDocumentId: true, siren: true, adresseReceptionStatuts: true,
} satisfies Prisma.CompanySettingsSelect;

export const SELECTION_MENTIONS_PDF = { mentions: true, cgv: true, penalites: true, escompte: true, indemniteForfaitaire: true } satisfies Prisma.MentionsLegalesVersionSelect;

// Signal de chaque brouillon de la liste (null pour une pièce émise), avec son modèle préfiguré et le réglage déjà lus.
async function signauxSignesPdf(tx: Prisma.TransactionClient, prefigures: Awaited<ReturnType<typeof prefigurerBrouillonsAvecSources>>, controleActive: boolean): Promise<Map<string, string | null>> {
  const ids = [...prefigures.keys()];
  if (!ids.length) return new Map();
  const pieces = await tx.facture.findMany({ where: { id: { in: ids } }, select: SELECTION_TEXTES });
  const societeLue = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: SELECTION_SOCIETE_PDF });
  // Version que l'émission copierait : la version active publiée (mêmes critères que la préfiguration et l'émission).
  const mentions = await tx.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: SELECTION_MENTIONS_PDF });
  const casIds = [...new Set(pieces.flatMap((p) => p.lignes.flatMap((l) => (l.casTvaZeroId ? [l.casTvaZeroId] : []))))];
  const cas = casIds.length ? await tx.casTvaZero.findMany({ where: { id: { in: casIds } }, select: { id: true, tvaMention: true } }) : [];
  const mentionParCas = new Map(cas.map((c) => [c.id, c.tvaMention]));
  // Texte que l'émission copierait pour une échéance régularisée (contratsRecurrents/facturation.ts : paramètre, ou sa valeur par défaut en base).
  const regularisee = pieces.some((p) => p.lignes.some((l) => l.echeanceFacturee?.regularisation === true));
  const parametres = regularisee ? await tx.parametres.findUnique({ where: { id: 'singleton' }, select: { mentionRegularisation: true } }) : null;
  const societe = societeLue ? identiteNormalisee(societeLue) : null;
  const memo = new Map<string, string[]>();
  return new Map(pieces.map((p) => {
    const { modele, source } = prefigures.get(p.id)!;
    const lignes: LignePdf[] = p.lignes.map((l) => ({
      ordre: l.ordre, designation: l.designation, unite: l.unite, tauxTva: Number(l.tauxTva),
      tvaMention: l.casTvaZeroId ? mentionParCas.get(l.casTvaZeroId) ?? null : null, regularisee: l.echeanceFacturee?.regularisation === true,
    }));
    return [p.id, signalSignesPdf({ source, modele, societe, lignes, mentionEngagementRestant: p.mentionEngagementRestant, mentions, mentionRegularisation: parametres?.mentionRegularisation ?? null, controleActive }, memo)];
  }));
}

// Ajoute à chaque pièce de la liste `signalFactureElectronique` (./signalFactureElectronique.ts) et `signalSignesPdf`, à partir
// d'une seule préfiguration ; null pour toute pièce émise. Route GET /api/factures (./routes.ts).
export async function avecSignauxDuBrouillon<F extends { id: string; statut: string }>(tx: Prisma.TransactionClient, factures: F[]): Promise<Array<F & { signalFactureElectronique: string | null; signalSignesPdf: string | null }>> {
  const ids = factures.filter((f) => f.statut === 'BROUILLON').map((f) => f.id);
  if (!ids.length) return (await avecSignalFactureElectronique(tx, factures)).map((f) => ({ ...f, signalSignesPdf: null }));
  const [prefigures, controleActive] = await Promise.all([prefigurerBrouillonsAvecSources(tx, ids), controleFactureElectroniqueActive(tx)]);
  const signaux = await signauxSignesPdf(tx, prefigures, controleActive);
  return factures.map((f) => {
    const prefigure = prefigures.get(f.id);
    return {
      ...f,
      signalFactureElectronique: prefigure ? signalFactureElectronique(prefigure.modele, controleActive) : null,
      signalSignesPdf: signaux.get(f.id) ?? null,
    };
  });
}
