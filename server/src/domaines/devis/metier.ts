import express from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { voitPrixAchatDevis } from '../../droits/visibilite';
import { FUSEAU_HORAIRE_PAR_DEFAUT, anneeEntreprise } from '../../commun/dates';
import { PLAFOND_MONTANT, arrondiCommercialLigneHt, centimesTtcLigne, totauxPiece, sommeMontants, differenceExacte } from '../../commun/montants';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { estTauxTvaFrancais, REFUS_TAUX_TVA } from '../../commun/tva';
import { getCompanySettings } from '../administration/metier';
import { type CatalogueFamily, catalogueFamily } from '../catalogue/metier';
import { type SaisieTempsPasse, drapeauDevisTempsPasse, lireLigneTempsPasse, resoudreLigneTempsPasse, REFUS_NATURE_LIGNE_EXISTANTE, REFUS_PRIX_ACHAT_TEMPS_PASSE, TempsPasseSaisieError } from './tempsPasse';
import { type ConditionsPrixAbonnement, type LignePrixAbonnement, prixAbonnementDevis } from './abonnementCalcul';
import { type SaisieForfait, estLigneForfait, lireLigneForfait, resoudreLigneForfait, ForfaitSaisieError, REFUS_NATURE_LIGNE_FORFAIT, REFUS_PRIX_ACHAT_FORFAIT } from './forfaitMainOeuvre';

// Référence d'affaire portée par le chantier : celle du devis Iris dont il est issu
// (A26-0001), attribuée par la séquence annuelle à la création du devis et recopiée
// telle quelle par la conversion. Le format est donc celui qu'Iris émet lui-même —
// `nouveauNumeroDevis()` en est la seule source. La saisie reste normalisée (espaces
// retirés, minuscule acceptée) pour qu'une référence recopiée à la main soit acceptée.
const FORMAT_NUMERO_DEVIS = /^A\d{2}-\d{4,}$/;

export function normaliserNumeroDevis(valeur: unknown): string {
  return String(valeur ?? '').trim().toUpperCase();
}

// Retourne un message d'erreur si la référence est absente ou mal formée, sinon null.
export function erreurNumeroDevis(numeroDevis: string): string | null {
  if (!numeroDevis) return 'Veuillez saisir la référence d’affaire.';
  if (!FORMAT_NUMERO_DEVIS.test(numeroDevis)) {
    return 'La référence d’affaire doit être au format AAA-NNNN : un A, l’année sur deux chiffres, un tiret et le rang (exemple : A26-0001).';
  }
  return null;
}

// Vérifie qu'aucun AUTRE chantier ne porte déjà cette référence. Le contrôle est
// volontairement applicatif et non porté par un index unique en base : un chantier peut
// couvrir deux affaires du même client, et un index rendrait ces cas immodifiables. La
// règle ne s'applique donc qu'aux références nouvellement saisies.
export async function numeroDevisDejaPris(numeroDevis: string, chantierIdExclu?: string): Promise<boolean> {
  const existant = await prisma.chantier.findFirst({ where: { numeroDevis }, select: { id: true } });
  return !!existant && existant.id !== chantierIdExclu;
}

// --- Devis natifs versionnés ---
export class DevisSaisieError extends Error {}
// Refus qui ne vient pas de la saisie mais de l'état de l'affaire : la requête est bien
// formée, c'est le monde qui s'y oppose. 409, pas 400.
export class DevisConflitError extends Error {}
// Requête bien formée, mais réservée à d'autres comptes (prix d'achat prévu) : 403.
export class DevisDroitError extends Error {}
// Devis inconnu (#252, N3 ; #426 pour le devis) : 404 sur toutes les routes du domaine, comme le statut,
// l'acompte, la duplication, l'envoi et le PDF.
export class DevisIntrouvableError extends Error { constructor() { super('Devis introuvable.'); } }

// Demande de reprise du catalogue, ou de conservation d'une ligne existante, portée par une
// ligne saisie. `devisPayload` ne fait que la valider ; `resoudreLignesDevis` la résout en base.
// Une ligne au temps passé porte en plus sa saisie (`tempsPasse`), une ligne au jour ou à la demi-journée la
// sienne (`forfait`) : leur prix est fixé à la résolution.
type ReferenceLigneDevis = { ligneId: string | null; catalogue: { famille: CatalogueFamily; id: string } | null; prixAchatUnitaireHt: number | null | undefined; tempsPasse?: SaisieTempsPasse; forfait?: SaisieForfait };
// Ligne validée : une ligne au temps passé ou au forfait n'a ni prix, ni TVA, ni totaux avant sa résolution.
type LigneDevisValidee = { ordre: number; designation: string; nature: string; quantite: number; prixUnitaireHt: number | null; tauxTva: number | null; totalHt: number | null; totalTtc: number | null; unite: string | null };
// Prix d'achat prévu : facultatif ; `undefined` signifie « non transmis », null « effacé ».
function prixAchatSaisi(item: Record<string, unknown>): number | null | undefined {
  const prixAchatUnitaireHt = item.prixAchatUnitaireHt === undefined ? undefined
    : item.prixAchatUnitaireHt === null || item.prixAchatUnitaireHt === '' ? null
    : nombreDecimalNonNegatif(item.prixAchatUnitaireHt, 10, true);
  if (prixAchatUnitaireHt === null && item.prixAchatUnitaireHt !== null && item.prixAchatUnitaireHt !== '') throw new DevisSaisieError('Prix d’achat prévu invalide.');
  return prixAchatUnitaireHt;
}
// Totaux d'un devis depuis ses lignes chiffrées. Comme les factures et avoirs, la TVA est arrondie sur
// la base HT cumulée de chaque taux.
export function totauxDevis(lignes: { tauxTva: number; totalHt: number }[]) {
  const { totalHt, totalTva, totalTtc } = totauxPiece(lignes);
  if (totalTtc > PLAFOND_MONTANT) throw new DevisSaisieError('Montant de devis hors des limites acceptées.');
  return { totalHt, totalTva, totalTtc };
}
// Budgets de l'affaire à la conversion d'un devis en chantier, en sommes exactes de lignes déjà arrondies au centime (#684) :
// matériel vendu (lignes de fourniture), main-d'œuvre vendue (total HT moins matériel vendu) et coût d'achat prévu (point 15 :
// chaque ligne à son prix d'achat prévu × quantité, arrondie au centime comme une ligne ; une fourniture sans prix d'achat compte
// pour zéro, réponse « Zéro » du 30-10-2026, et une ligne de main-d'œuvre qui en porte un s'y ajoute, réponse « Ajouté au coût
// prévu », même jour).
type LigneBudgetDevis = { nature: string; totalHt: unknown; quantite: unknown; prixAchatUnitaireHt: unknown };
// Une ligne lue sans sa colonne de prix d'achat (`undefined`) est une erreur de programmation, et non une ligne sans prix
// d'achat (`null`, qui compte pour zéro) : elle est refusée (500, trace serveur) au lieu de compter pour zéro (#693, N3).
// Le coût prévu, somme de lignes bornées, peut dépasser la colonne `Chantier.coutMaterielPrevu` (Decimal(12, 2), soit
// PLAFOND_MONTANT) : refus métier au lieu d'une erreur 500 de la base (#372, N1). Les budgets vendus sont bornés par le total
// du devis, lui-même borné à la saisie.
export function budgetsConversionDevis(devis: { totalHt: unknown; lignes: LigneBudgetDevis[] }) {
  if (devis.lignes.some(l => l.prixAchatUnitaireHt === undefined)) throw new Error('Ligne de devis lue sans son prix d’achat prévu.');
  const budgetMaterielVendu = sommeMontants(devis.lignes.filter(l => l.nature === 'FOURNITURE').map(l => l.totalHt));
  const budgetMainOeuvreVendu = differenceExacte(devis.totalHt, budgetMaterielVendu);
  const coutMaterielPrevu = sommeMontants(devis.lignes.map(l => (l.prixAchatUnitaireHt === null
    ? 0 : arrondiCommercialLigneHt(String(l.quantite), String(l.prixAchatUnitaireHt)))));
  if (coutMaterielPrevu > PLAFOND_MONTANT) throw new DevisSaisieError('Coût d’achat prévu du devis hors des limites acceptées : le chantier ne peut pas le porter.');
  return { budgetMaterielVendu, budgetMainOeuvreVendu, coutMaterielPrevu };
}
export function devisPayload(body: Record<string, unknown>) {
  const clientId = String(body.clientId || '').trim(), objet = String(body.objet || '').trim();
  const lignes = Array.isArray(body.lignes) ? body.lignes : [];
  // Un devis qui envoie un abonnement (lot K-5a-1, ./abonnement.ts) peut ne porter aucune ligne à prix unique : un devis
  // d'abonnement seul (choix par défaut, à confirmer). Son total est alors nul et il n'exige pas d'acompte. Le refus d'un
  // corps sans ligne reste rendu ici, avant les autres contrôles (ordre des refus de #570) : un devis d'abonnement seul
  // se modifie donc en renvoyant son abonnement, ce qu'une clé d'intégration ne peut pas faire (choix par défaut, le plus
  // restrictif, à confirmer).
  const avecAbonnement = !!body.abonnement && typeof body.abonnement === 'object' && !Array.isArray(body.abonnement);
  if (!clientId || !objet || objet.length > 300 || (!lignes.length && !avecAbonnement)) throw new DevisSaisieError('Client, objet et au moins une ligne sont requis.');
  // Marqueur du devis au temps passé : absent, un PATCH garde celui du devis (cf. modifierDevis).
  const auTempsPasse = drapeauDevisTempsPasse(body.auTempsPasse);
  const references: ReferenceLigneDevis[] = [];
  const lignesCalculees = lignes.map((ligne, ordre): LigneDevisValidee => {
    const item = (ligne && typeof ligne === 'object' ? ligne : {}) as Record<string, unknown>, designation = String(item.designation || '').trim(), nature = String(item.nature || 'MAIN_OEUVRE');
    const ligneId = item.ligneId === undefined || item.ligneId === null ? null : String(item.ligneId);
    const lireCatalogue = (): ReferenceLigneDevis['catalogue'] => {
      if (item.catalogueFamille === undefined || item.catalogueFamille === null) return null;
      const famille = catalogueFamily(String(item.catalogueFamille));
      const id = typeof item.catalogueId === 'string' ? item.catalogueId.trim() : '';
      if (!famille || !id) throw new DevisSaisieError('Fiche catalogue de la ligne invalide.');
      return { famille, id };
    };
    // Ligne de main d'œuvre au jour ou à la demi-journée : son prix, sa TVA, son unité et ses totaux
    // viennent de la main d'œuvre, à la résolution (resoudreLignesDevis, ./forfaitMainOeuvre.ts).
    if (estLigneForfait(item)) {
      const catalogue = lireCatalogue();
      const forfait = lireLigneForfait(item, ligneId, catalogue);
      if (!designation || designation.length > 500) throw new DevisSaisieError('Ligne de devis invalide.');
      const prixAchatUnitaireHt = prixAchatSaisi(item);
      if (prixAchatUnitaireHt !== undefined && prixAchatUnitaireHt !== null) throw new ForfaitSaisieError(REFUS_PRIX_ACHAT_FORFAIT);
      references.push({ ligneId, catalogue, prixAchatUnitaireHt, forfait: forfait.saisie });
      return { ordre, designation, nature: 'MAIN_OEUVRE', quantite: forfait.quantite, prixUnitaireHt: null, tauxTva: null, totalHt: null, totalTtc: null, unite: null };
    }
    // Ligne « main d'œuvre au temps passé » : son prix, sa TVA et ses totaux viennent de la main
    // d'œuvre, à la résolution (resoudreLignesDevis).
    if (item.tempsPasse !== undefined && item.tempsPasse !== null && item.tempsPasse !== false) {
      const catalogue = lireCatalogue();
      const tempsPasse = lireLigneTempsPasse(item, ligneId, catalogue)!;
      if (!designation || designation.length > 500) throw new DevisSaisieError('Ligne de devis invalide.');
      const prixAchatUnitaireHt = prixAchatSaisi(item);
      if (prixAchatUnitaireHt !== undefined && prixAchatUnitaireHt !== null) throw new TempsPasseSaisieError(REFUS_PRIX_ACHAT_TEMPS_PASSE);
      references.push({ ligneId, catalogue, prixAchatUnitaireHt, tempsPasse: tempsPasse.saisie });
      return { ordre, designation, nature: 'MAIN_OEUVRE', quantite: tempsPasse.quantite, prixUnitaireHt: null, tauxTva: null, totalHt: null, totalTtc: null, unite: null };
    }
    // Mêmes échelles que les factures : le calcul entier ne doit jamais recevoir une précision
    // que ses unités (millièmes / centimes) ne représentent pas.
    const quantite = nombreDecimalNonNegatif(item.quantite, 9, false, 3);
    const prixUnitaireHt = nombreDecimalNonNegatif(item.prixUnitaireHt, 10, true);
    const tauxTva = item.tauxTva === undefined || item.tauxTva === null ? 20 : nombreDecimalNonNegatif(item.tauxTva, 3, true);
    const unite = item.unite === undefined || item.unite === null ? null : String(item.unite).trim() || null;
    if (!['MAIN_OEUVRE', 'FOURNITURE'].includes(nature) || !designation || designation.length > 500 || quantite === null || quantite <= 0 || prixUnitaireHt === null || tauxTva === null || tauxTva > 100 || (unite !== null && unite.length > 40)) throw new DevisSaisieError('Ligne de devis invalide.');
    if (!estTauxTvaFrancais(tauxTva)) throw new DevisSaisieError(REFUS_TAUX_TVA);
    const totalHt = arrondiCommercialLigneHt(quantite, prixUnitaireHt);
    const totalTtc = centimesTtcLigne(totalHt, tauxTva);
    // Même plafond que les factures : au-delà, la colonne Decimal(12, 2) refuserait le montant.
    if (totalTtc > PLAFOND_MONTANT) throw new DevisSaisieError('Montant de ligne hors des limites acceptées.');
    const prixAchatUnitaireHt = prixAchatSaisi(item);
    const catalogue = lireCatalogue();
    references.push({ ligneId, catalogue, prixAchatUnitaireHt });
    return { ordre, designation, nature, quantite, prixUnitaireHt, tauxTva, totalHt, totalTtc, unite };
  });
  // Les totaux d'un devis qui porte une ligne au temps passé ou au forfait ne se connaissent qu'une fois
  // son prix fixé par le serveur : les routes les calculent toujours sur les lignes résolues (totauxDevis).
  const totaux = lignesCalculees.some((ligne) => ligne.totalHt === null) ? { totalHt: null, totalTva: null, totalTtc: null }
    : totauxDevis(lignesCalculees as { tauxTva: number; totalHt: number }[]);
  return { clientId, objet, auTempsPasse, lignesCalculees, references, ...totaux };
}

// --- Catalogue dans les devis (lot pilote 2, décision A8 du 16-10-2026) ---
// Nature de ligne proposée selon la famille de la fiche (choix par défaut, à confirmer) : une
// prestation est de la main-d'œuvre, un article ou un équipement une fourniture.
export const NATURE_DEVIS_PAR_FAMILLE: Record<CatalogueFamily, 'MAIN_OEUVRE' | 'FOURNITURE'> = { prestations: 'MAIN_OEUVRE', articles: 'FOURNITURE', equipements: 'FOURNITURE' };

// --- Heures prévues (lot « budget et heures prévues du chantier », réponses de Nelson du 30-10-2026) ---
// Une ligne de main-d'œuvre compte sa quantité × ses minutes prévues par unité ÷ 60, ou sa quantité en
// heures quand elle n'en porte pas (schema.prisma, DevisLigne.minutesPrevuesUnite) ; une fourniture n'en
// compte jamais. Le total, exact puis arrondi au centième d'heure comme les heures vendues du chantier,
// est celui que la conversion reprend et que l'écran du devis affiche ; ni le PDF ni le contenu signé ne
// le portent (« Écran seulement »).
// La somme se fait en minutes, exacte (quantité au millième × minutes au centième), puis se divise une seule
// fois par 60 : diviser chaque ligne arrondirait chaque quotient à 20 chiffres significatifs, et un total qui
// tombe au demi-centième d'heure passerait juste en dessous (0,1 × 5, 20 et 20 minutes : 0,075 h, 0,08 h).
export const PLAFOND_HEURES_PREVUES = new Prisma.Decimal('99999999.99'); // Chantier.heuresVendues, Decimal(10, 2)
// `minutesPrevuesUnite` est obligatoire (#378) : une ligne de main-d'œuvre lue sans la colonne (`undefined`) reviendrait sans
// erreur à l'ancienne règle d'une heure par unité ; elle est refusée (500, trace serveur). `null` reste la ligne d'avant les
// minutes prévues, comptée une heure par unité.
export function heuresPrevuesLignes(lignes: { nature: string; quantite: Prisma.Decimal.Value; minutesPrevuesUnite: Prisma.Decimal.Value | null }[]): Prisma.Decimal {
  const minutes = lignes.filter((ligne) => ligne.nature === 'MAIN_OEUVRE').reduce((somme, ligne) => {
    if (ligne.minutesPrevuesUnite === undefined) throw new Error('Ligne de main-d’œuvre lue sans ses minutes prévues.');
    const quantite = new Prisma.Decimal(ligne.quantite);
    return somme.plus(quantite.times(ligne.minutesPrevuesUnite === null || ligne.minutesPrevuesUnite === undefined ? 60 : ligne.minutesPrevuesUnite));
  }, new Prisma.Decimal(0));
  return minutes.dividedBy(60).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

// Retire le prix d'achat prévu de toutes les lignes d'un devis, ou d'une liste de devis, et y ajoute
// le total de ses heures prévues. L'abonnement du devis (lot K-5a-1) reçoit les prix de chaque ligne et ses totaux par mois
// et par période (./abonnementCalcul.ts), ceux du PDF.
export function devisPourLecteur<T>(req: express.Request, valeur: T): T {
  const voitPrixAchat = voitPrixAchatDevis(req);
  const lire = (devis: unknown): unknown => {
    if (!devis || typeof devis !== 'object' || !Array.isArray((devis as { lignes?: unknown }).lignes)) return devis;
    const lignes = (devis as { lignes: Record<string, unknown>[] }).lignes;
    const heuresPrevues = heuresPrevuesLignes(lignes as { nature: string; quantite: number; minutesPrevuesUnite: number | null }[]).toNumber();
    const abonnement = (devis as { abonnement?: (ConditionsPrixAbonnement & { lignes: LignePrixAbonnement[] }) | null }).abonnement;
    return {
      ...(devis as object), heuresPrevues, ...(voitPrixAchat ? {} : { lignes: lignes.map(({ prixAchatUnitaireHt: _masque, ...ligne }) => ligne) }),
      ...(abonnement ? { abonnement: (() => { const prix = prixAbonnementDevis(abonnement); return { ...abonnement, lignes: prix.lignes, totaux: { mensuel: prix.mensuel, periode: prix.periode } }; })() } : {}),
    };
  };
  return (Array.isArray(valeur) ? valeur.map(lire) : lire(valeur)) as T;
}

type LigneDevisExistante = {
  id: string; reference: string | null; catalogueFamille: string | null; catalogueId: string | null; prixAchatUnitaireHt: Prisma.Decimal | null;
  tempsPasse: boolean; tarifTempsPasse: string | null; prixUnitaireHt: Prisma.Decimal; tauxTva: Prisma.Decimal; minutesPrevuesUnite: Prisma.Decimal | null;
  forfaitMainOeuvre: string | null; tarifForfait: string | null;
};
// Résout la copie du catalogue et le prix d'achat prévu de chaque ligne saisie :
//  - une ligne existante du devis (`ligneId`) garde sa fiche d'origine et sa référence, copiées
//    à son ajout : modifier ou désactiver la fiche ensuite n'y change rien ;
//  - une nouvelle ligne reprise du catalogue exige une fiche existante et active, dont la
//    référence est recopiée par le serveur ;
//  - le prix d'achat prévu n'est écrit que par l'administration et l'assistante technique, en session
//    (ecritPrixAchatDevis). Sinon, une ligne existante garde le sien, et une nouvelle ligne du
//    catalogue reprend celui de la fiche ;
//  - la ligne au temps passé prend le prix, la TVA et la référence de sa main d'œuvre à son ajout,
//    puis les garde (./tempsPasse.ts) ; la ligne au jour ou à la demi-journée aussi, avec son unité et
//    ses minutes prévues (./forfaitMainOeuvre.ts) ; une ligne existante ne change pas de nature ;
//  - les minutes prévues par unité sont copiées comme la référence, jamais saisies : la durée
//    indicative d'une prestation qui n'est pas une main d'œuvre, 0 sans durée (« Durée indicative ») ;
//    les heures par jour de la main d'œuvre × 60, ou × 30, pour une ligne au jour ou à la demi-journée ;
//    vides pour une main d'œuvre à l'heure et une ligne saisie à la main (« Sa quantité »). Un article
//    ou un équipement n'a pas de durée : 0 (choix par défaut, à confirmer ; seule une ligne de
//    main-d'œuvre compte des heures).
// Les lignes rendues sont toutes chiffrées : les totaux du devis se calculent dessus (totauxDevis).
export async function resoudreLignesDevis(
  db: Prisma.TransactionClient | typeof prisma,
  payload: ReturnType<typeof devisPayload>,
  existantes: LigneDevisExistante[],
  ecritPrixAchat: boolean,
) {
  if (!ecritPrixAchat && payload.references.some((r) => r.prixAchatUnitaireHt !== undefined)) {
    throw new DevisDroitError('Le prix d’achat prévu est réservé à l’administration et à l’assistante technique.');
  }
  const parId = new Map(existantes.map((ligne) => [ligne.id, ligne]));
  const vues = new Set<string>();
  const lignes = [];
  for (const [index, ligne] of payload.lignesCalculees.entries()) {
    const reference = payload.references[index];
    let existante: LigneDevisExistante | null = null;
    if (reference.ligneId) {
      existante = parId.get(reference.ligneId) ?? null;
      if (!existante || vues.has(reference.ligneId)) throw new DevisSaisieError('Ligne de devis inconnue : rechargez le devis.');
      vues.add(reference.ligneId);
      if (existante.tempsPasse !== !!reference.tempsPasse) throw new TempsPasseSaisieError(REFUS_NATURE_LIGNE_EXISTANTE);
      if ((existante.forfaitMainOeuvre !== null) !== !!reference.forfait) throw new ForfaitSaisieError(REFUS_NATURE_LIGNE_FORFAIT);
    }
    if (reference.tempsPasse) {
      lignes.push(await resoudreLigneTempsPasse(db, ligne, reference.tempsPasse, reference.catalogue, existante));
      continue;
    }
    if (reference.forfait) {
      lignes.push(await resoudreLigneForfait(db, ligne, reference.forfait, reference.catalogue, existante));
      continue;
    }
    let copie: { reference: string | null; catalogueFamille: string | null; catalogueId: string | null; prixAchatUnitaireHt: Prisma.Decimal | number | null; minutesPrevuesUnite: Prisma.Decimal | number | null };
    if (existante) {
      copie = { reference: existante.reference, catalogueFamille: existante.catalogueFamille, catalogueId: existante.catalogueId, prixAchatUnitaireHt: existante.prixAchatUnitaireHt, minutesPrevuesUnite: existante.minutesPrevuesUnite };
    } else if (reference.catalogue) {
      // Lue par `db`, donc dans la transaction verrouillée de la modification, et non par le client global.
      const delegues = { prestations: db.cataloguePrestation, articles: db.catalogueArticle, equipements: db.catalogueEquipement };
      const prestation = reference.catalogue.famille === 'prestations';
      const fiche = await (delegues[reference.catalogue.famille] as unknown as { findUnique: (args: unknown) => Promise<{ reference: string; actif: boolean; prixAchatHt: Prisma.Decimal | null; estMainOeuvre?: boolean; dureeIndicativeMin?: number | null } | null> })
        .findUnique({ where: { id: reference.catalogue.id }, select: { reference: true, actif: true, prixAchatHt: true, ...(prestation ? { estMainOeuvre: true, dureeIndicativeMin: true } : {}) } });
      if (!fiche || !fiche.actif) throw new DevisSaisieError('Fiche catalogue introuvable ou désactivée.');
      const minutesPrevuesUnite = prestation && fiche.estMainOeuvre ? null : fiche.dureeIndicativeMin ?? 0;
      copie = { reference: fiche.reference, catalogueFamille: reference.catalogue.famille, catalogueId: reference.catalogue.id, prixAchatUnitaireHt: fiche.prixAchatHt, minutesPrevuesUnite };
    } else {
      copie = { reference: null, catalogueFamille: null, catalogueId: null, prixAchatUnitaireHt: null, minutesPrevuesUnite: null };
    }
    if (ecritPrixAchat && reference.prixAchatUnitaireHt !== undefined) copie.prixAchatUnitaireHt = reference.prixAchatUnitaireHt;
    // Une ligne ordinaire est déjà chiffrée par devisPayload.
    lignes.push({ ...ligne, prixUnitaireHt: ligne.prixUnitaireHt!, tauxTva: ligne.tauxTva!, totalHt: ligne.totalHt!, totalTtc: ligne.totalTtc!, ...copie, tempsPasse: false, tarifTempsPasse: null, forfaitMainOeuvre: null, tarifForfait: null });
  }
  return lignes;
}

// La signature exposée par les réponses JSON (session et clés d'intégration) garde les champs
// d'avant le lot 6a-2 : les copies prises à la signature (identité, client, adresse de
// facturation, fuseau) ne servent qu'au PDF, réservé aux sessions. Une clé « devis:read » ne
// lit pas ainsi l'adresse d'un client, que seul le scope « clients:read » lui ouvre.
const SIGNATURE_DEVIS_EXPOSEE = { id: true, devisId: true, enregistreParId: true, signataire: true, empreinte: true, signeLe: true } as const;
// Les conversions du devis (lot 4 suite : deux au plus, de types différents), dans leur ordre.
// L'abonnement du devis (lot K-5a-1), avec ses lignes dans leur ordre.
export const abonnementDevisInclude = { include: { lignes: { orderBy: { ordre: 'asc' as const } } } };
export const devisInclude = { lignes: { orderBy: { ordre: 'asc' as const } }, client: true, commercial: { select: { id: true, name: true } }, conversions: { orderBy: { rang: 'asc' as const } }, signature: { select: SIGNATURE_DEVIS_EXPOSEE }, abonnement: abonnementDevisInclude };
function montantDevisFige(value: Prisma.Decimal | number | string | null, decimales: number): string | null {
  return value === null ? null : new Prisma.Decimal(value).toFixed(decimales);
}
export function contenuDevisSigne(devis: {
  id: string; dossierId: string; numero: string; version: number; clientId: string; objet: string;
  acompteExige: boolean; tauxAcompte: Prisma.Decimal | null; totalHt: Prisma.Decimal; totalTva: Prisma.Decimal; totalTtc: Prisma.Decimal;
  auTempsPasse: boolean; pasTempsPasseMinutes: number | null; tempsMinimumMinutes: number | null;
  lignes: {
    ordre: number; designation: string; nature: string; reference: string | null; unite: string | null; quantite: Prisma.Decimal; prixUnitaireHt: Prisma.Decimal; tauxTva: Prisma.Decimal; totalHt: Prisma.Decimal; totalTtc: Prisma.Decimal;
    tempsPasse: boolean; tarifTempsPasse: string | null; forfaitMainOeuvre: string | null; tarifForfait: string | null;
  }[];
}) {
  // Le prix d'achat prévu, donnée interne, n'entre jamais dans ce que le client signe. Le marqueur et
  // le pas d'un devis au temps passé, et le tarif de sa ligne au temps passé, y entrent ; ils ne
  // figurent pas dans le contenu d'un devis ordinaire, dont l'empreinte reste celle d'avant ce lot. Le
  // temps minimum facturé y entre depuis le lot « facture au temps passé », sauf sur un devis antérieur
  // (minimum vide), dont le contenu reste celui d'alors. Le forfait et le tarif d'une ligne au jour ou à
  // la demi-journée y entrent avec cette ligne seulement : l'empreinte d'un devis qui n'en porte pas ne
  // change pas. Les minutes prévues n'y entrent jamais (« Écran seulement »).
  return {
    devisId: devis.id, dossierId: devis.dossierId, numero: devis.numero, version: devis.version,
    clientId: devis.clientId, objet: devis.objet, acompteExige: devis.acompteExige,
    tauxAcompte: montantDevisFige(devis.tauxAcompte, 2), totalHt: montantDevisFige(devis.totalHt, 2),
    totalTva: montantDevisFige(devis.totalTva, 2), totalTtc: montantDevisFige(devis.totalTtc, 2),
    ...(devis.auTempsPasse ? { auTempsPasse: true, pasTempsPasseMinutes: devis.pasTempsPasseMinutes } : {}),
    ...(devis.auTempsPasse && devis.tempsMinimumMinutes !== null ? { tempsMinimumMinutes: devis.tempsMinimumMinutes } : {}),
    lignes: devis.lignes.map(ligne => ({
      ordre: ligne.ordre, designation: ligne.designation, nature: ligne.nature, reference: ligne.reference, unite: ligne.unite,
      quantite: montantDevisFige(ligne.quantite, 3), prixUnitaireHt: montantDevisFige(ligne.prixUnitaireHt, 2),
      tauxTva: montantDevisFige(ligne.tauxTva, 2), totalHt: montantDevisFige(ligne.totalHt, 2), totalTtc: montantDevisFige(ligne.totalTtc, 2),
      ...(ligne.tempsPasse ? { tempsPasse: true, tarifTempsPasse: ligne.tarifTempsPasse } : {}),
      ...(ligne.forfaitMainOeuvre !== null ? { forfaitMainOeuvre: ligne.forfaitMainOeuvre, tarifForfait: ligne.tarifForfait } : {}),
    })),
  };
}
// Copie à l'identique d'une ligne (révision, duplication) : la copie du catalogue, le prix
// d'achat prévu, les minutes prévues, la ligne au temps passé (son tarif et son prix figés) et la
// ligne au jour ou à la demi-journée (son forfait, son tarif et son prix figés) suivent, comme les
// montants.
export function copieLigneDevis({ ordre, designation, nature, quantite, prixUnitaireHt, tauxTva, totalHt, totalTtc, unite, reference, catalogueFamille, catalogueId, prixAchatUnitaireHt, tempsPasse, tarifTempsPasse, minutesPrevuesUnite, forfaitMainOeuvre, tarifForfait }: {
  ordre: number; designation: string; nature: string; quantite: Prisma.Decimal; prixUnitaireHt: Prisma.Decimal; tauxTva: Prisma.Decimal; totalHt: Prisma.Decimal; totalTtc: Prisma.Decimal;
  unite: string | null; reference: string | null; catalogueFamille: string | null; catalogueId: string | null; prixAchatUnitaireHt: Prisma.Decimal | null;
  tempsPasse: boolean; tarifTempsPasse: string | null; minutesPrevuesUnite: Prisma.Decimal | null; forfaitMainOeuvre: string | null; tarifForfait: string | null;
}) {
  return { ordre, designation, nature, quantite, prixUnitaireHt, tauxTva, totalHt, totalTtc, unite, reference, catalogueFamille, catalogueId, prixAchatUnitaireHt, tempsPasse, tarifTempsPasse, minutesPrevuesUnite, forfaitMainOeuvre, tarifForfait };
}
// Client désactivé (#438 ; décision de Nelson du 04-12-2026 : « A refusé il faudrzit alors reactivé le client avant de
// pouvoir passer en chantier, idem pour l'envoi, la signature et les changement de status du devis ») : la conversion
// en chantier, la signature, l'envoi et le changement de statut d'un devis (« Refuser » et « Repasser en brouillon »
// compris : lecture retenue, à corriger par Nelson si besoin) sont refusés tant que son client est désactivé.
// Réponses de Nelson du 05-12-2026 : la constatation de l'acompte est permise (« un argent déjà reçu doit pouvoir
// s'enregistrer, et les règlements restent déjà permis pour ces clients ») ; l'annulation aussi (« elle reste permise,
// c'est logique ») : l'annulation ferme l'affaire et ne crée rien. Lu sous le verrou du devis, sans verrou du client
// (course bénigne, comme la création d'une intervention ou d'un contrat).
export function refusClientDesactive(consequence: string): string {
  return `Le client de ce devis est désactivé : ${consequence}. Réactivez d’abord sa fiche.`;
}
export async function clientDuDevisActif(tx: Prisma.TransactionClient, clientId: string): Promise<boolean> {
  return !!await tx.client.findFirst({ where: { id: clientId, actif: true }, select: { id: true } });
}

export async function verrouillerDevis(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
  const lignes = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "Devis" WHERE "id" = ${id} FOR UPDATE`);
  return lignes.length === 1;
}
// Taux d'acompte envoyé (#252). Le refus d'un taux saisi invalide est annoncé par la question de Claude Code du
// 16-11-2026 (« Il sera refusé (400). ») ; la réponse de Nelson, « Refuser 0 % (Recommandé) », porte sur 0 %.
// La clé absente et la valeur vide (null, chaîne vide) ne sont pas une saisie ; toute autre valeur est contrôlée,
// qu'un acompte soit exigé ou non : un nombre de 0 à 100, au plus trois chiffres et deux décimales, virgule
// admise. Ce contrôle de forme précède la transaction, comme celui des lignes : il passe avant le 404 et les 409.
export const REFUS_TAUX_ACOMPTE = 'Le taux d’acompte doit être un pourcentage de 0 à 100, avec au plus deux décimales (par exemple 30 ou 37,5).';
// 0 % envoyé avec un acompte exigé (décision de Nelson du 16-11-2026, « Refuser 0 % (Recommandé) » ; la description
// de l'option, texte de Claude Code, disait : « « Acompte exigé » avec 0 % est contradictoire : refusé avec un
// message. Pour ne pas demander d'acompte, on décoche « acompte exigé ». »). Le refus vise le 0 % envoyé ; un taux par
// défaut réglé à 0 % signifie qu'aucun acompte n'est exigé (réponse de Nelson du 17-11-2026, ci-dessous).
export const REFUS_ACOMPTE_ZERO = 'Un acompte exigé ne peut pas être de 0 % : indiquez un taux, ou décochez « Exiger un acompte ».';
export type TauxAcompteSaisi = { etat: 'absent' } | { etat: 'vide' } | { etat: 'valeur'; taux: number };
// Case « acompte exigé » envoyée (#570) : booléen strict, comme « auTempsPasse » du même corps. Lue par `!!`, la
// chaîne « false » exigeait un acompte au taux par défaut. Seul un client d'API peut envoyer autre chose qu'un
// booléen : l'écran envoie toujours la case. La clé absente garde son sens (création : non exigé ; modification :
// état du devis). Contrairement à « auTempsPasse », `null` est refusé (lecture retenue, à confirmer) : lu comme
// « absent », il garderait en silence un acompte exigé à qui voulait dire « non », et la case a deux valeurs par
// défaut (non exigé pour l'API, cochée d'office à l'écran). Contrôle de forme, avant la transaction comme celui du
// taux : il passe avant le 404 et les 409, après le refus d'un taux malformé.
export const REFUS_ACOMPTE_EXIGE = '« acompteExige » doit valoir true ou false.';
export function lireAcompteExigeSaisi(body: Record<string, unknown>): boolean | undefined {
  if (!Object.hasOwn(body, 'acompteExige')) return undefined;
  const valeur = body.acompteExige;
  if (typeof valeur !== 'boolean') throw new DevisSaisieError(REFUS_ACOMPTE_EXIGE);
  return valeur;
}
export function lireTauxAcompteSaisi(body: Record<string, unknown>): TauxAcompteSaisi {
  if (!Object.hasOwn(body, 'tauxAcompte')) return { etat: 'absent' };
  const valeur = body.tauxAcompte;
  if (valeur === null || (typeof valeur === 'string' && !valeur.trim())) return { etat: 'vide' };
  const taux = nombreDecimalNonNegatif(valeur, 3, true);
  if (taux === null || taux > 100) throw new DevisSaisieError(REFUS_TAUX_ACOMPTE);
  return { etat: 'valeur', taux };
}
// Le taux par défaut est lu par l'appelant avant sa transaction (#240, #250) : lu pendant celle-ci par le client
// global, il réclamait une seconde connexion du pool en gardant la première, et des modifications simultanées
// l'épuisaient jusqu'à l'expiration (500).
export function acompteDevisPayload(body: Record<string, unknown>, tauxAcompteDefaut: number, precedent?: { acompteExige: boolean; tauxAcompte: Prisma.Decimal | null; acompteRecuLe: Date | null }) {
  const saisi = lireTauxAcompteSaisi(body);
  const caseSaisie = lireAcompteExigeSaisi(body);
  // Après encaissement, les conditions qui ont déclenché celui-ci constituent une preuve :
  // elles sont reprises telles quelles, même si le formulaire réémet des valeurs différentes.
  if (precedent?.acompteRecuLe) return { acompteExige: precedent.acompteExige, tauxAcompte: precedent.tauxAcompte };
  const acompteExige = caseSaisie ?? (precedent ? precedent.acompteExige : false);
  if (!acompteExige) return { acompteExige, tauxAcompte: null };
  if (saisi.etat === 'valeur' && saisi.taux === 0) throw new DevisSaisieError(REFUS_ACOMPTE_ZERO);
  // Une valeur vide prend le taux par défaut, comme avant ce lot ; une clé absente, dans un PATCH portant sur les
  // lignes ou l'objet, ne renégocie pas silencieusement le taux : celui du devis précédent est gardé.
  const tauxRetenu = saisi.etat === 'valeur' ? saisi.taux
    : saisi.etat === 'absent' && precedent?.acompteExige ? precedent.tauxAcompte
      : null;
  if (tauxRetenu !== null) return { acompteExige, tauxAcompte: tauxRetenu };
  // Taux par défaut de la société réglé à 0 % : aucun acompte n'est exigé, même si la case est cochée (réponse de
  // Nelson du 17-11-2026 : « si l'accompte est reglé a 0% du coup rien n'est exiger en accompte et donc ne figure
  // pas sur la facture ni le devis »). Le devis est enregistré sans acompte ; l'écran le signale.
  if (Number(tauxAcompteDefaut) === 0) return { acompteExige: false, tauxAcompte: null };
  return { acompteExige, tauxAcompte: Number(tauxAcompteDefaut) };
}
export async function nouveauNumeroDevis() {
  const societe = await getCompanySettings();
  const annee = anneeEntreprise(new Date(), societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
  const [sequence] = await prisma.$queryRaw<{ dernierNumero: number }[]>(Prisma.sql`INSERT INTO "SequenceAffaire" ("annee", "dernierNumero") VALUES (${annee}, 1) ON CONFLICT ("annee") DO UPDATE SET "dernierNumero" = "SequenceAffaire"."dernierNumero" + 1 RETURNING "dernierNumero"`);
  return `A${String(annee).slice(-2)}-${String(sequence.dernierNumero).padStart(4, '0')}`;
}
