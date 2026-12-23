import type { Prisma, PrismaClient } from '@prisma/client';
import { TYPE_CLIENT_PARTICULIER, sirenExige } from '../clients/metier';
import { tvaDuTaux } from '../../commun/montants';
import { MOYEN_PAIEMENT_VIREMENT } from './copiesEmission';

// Modèle canonique EN16931 d'une facture ou d'un avoir (lot FE-2d-3a ; cadrage du 14-12-2026, v3 ; fiche FE-2,
// docs/FACTURATION-ELECTRONIQUE-CIBLE.md, § 4.3 « Composants » : « Un type TypeScript qui reprend les groupes et données de
// l'EN16931 (BG, BT), produit par une fonction pure depuis la facture figée. Les sorties ne lisent que lui. »). La même
// fonction lit une préfiguration de brouillon (./signalFactureElectronique.ts) : extension de « depuis la facture figée »,
// choix par défaut, à confirmer. Aucun montant n'est calculé : les montants sont copiés de la pièce, de sa ventilation figée
// et des échéances facturées (avis de l'expert-comptable du 14-12-2026 sur le cadrage, P-19 et R-A). Les codes de syntaxe
// (BT-24 profil, code de BT-8, correspondance de BT-81 vers UNTDID 4461) sont laissés à FE-3 (fiche FE-3).
// Données obligatoires : EX-19 de docs/FACTURATION-ELECTRONIQUE-EXIGENCES.md (sauf BT-24), EX-11 (BT-23), EX-15 (BT-8),
// EX-17 (notes PMT, PMD, AAB), EX-21 (BG-3) ; règles conditionnelles par catégorie de TVA de la norme EN 16931 (artefacts
// 1.3.17), lues par l'avis : donneesObligatoiresManquantes, plus bas.

type Jour = string; // AAAA-MM-JJ, date civile stockée à minuit UTC (comme formatDateFacture, ./metier.ts)
export const jourIso = (valeur: Date | string | null | undefined): Jour | null => (valeur ? new Date(valeur).toISOString().slice(0, 10) : null);
const texte = (valeur: string | null | undefined) => (typeof valeur === 'string' && valeur.trim() ? valeur.trim() : null);

// --- Source : ce que l'adaptateur d'une pièce émise (sourcePieceEmise, plus bas) ou d'un brouillon (préfiguration) fournit ---
export type SourceLigne = {
  ordre: number; designation: string; quantite: number; prixUnitaireHt: number; totalHt: number; tauxTva: number;
  uniteCode: string | null; tvaCategorie: string | null; tvaMotifCode: string | null; tvaMotifTexte: string | null;
  echeance: { montantBaseHt: number; remiseHt: number; montantHt: number; debut: Jour | null; fin: Jour | null } | null;
};
export type SourceAdresse = { adresse: string | null; complementAdresse: string | null; codePostal: string | null; ville: string | null; codePays: string | null };
export type SourcePiece = {
  type: string; numero: string | null; origine: string;
  dateEmission: Jour; dateEcheance: Jour | null; referenceAchat: string | null; categorieOperation: string | null; optionDebits: string | null;
  datePrestation: Jour | null; periodeDebut: Jour | null; periodeFin: Jour | null;
  totalHt: number; totalTva: number; totalTtc: number;
  vendeur: (SourceAdresse & { raisonSociale: string | null; nomCommercial: string | null; siret: string | null; siren: string | null; tvaIntra: string | null; adresseReceptionStatuts: string | null }) | null;
  acheteur: SourceAdresse & { raisonSociale: string | null; typeClient: string | null; siren: string | null; siret: string | null; tvaIntra: string | null; adresseFacturationElectronique: string | null };
  lieu: SourceAdresse & { texte: string | null };
  paiement: { moyen: string | null; iban: string | null; bic: string | null };
  mentions: { penalites: string | null; escompte: string | null; indemniteForfaitaire: string | null } | null;
  factureOrigine: { numero: string | null; dateEmission: Jour | null } | null;
  ventilation: { tauxTva: number; totalHt: number; totalTva: number }[];
  lignes: SourceLigne[];
};

// --- Modèle (noms français ; la donnée EN16931 en commentaire) ---
type AdresseCanonique = { ligne1: string | null; ligne2: string | null; ville: string | null; codePostal: string | null; codePays: string | null };
export type LigneCanonique = {
  rang: number; // BT-126
  quantite: number; // BT-129
  codeUnite: string | null; // BT-130
  montantNet: number; // BT-131
  prixNet: number; // BT-146 (BG-29)
  remisePrix: number | null; // BT-147 (R-A : ligne d'échéance remisée)
  prixBrut: number | null; // BT-148 (R-A)
  categorie: string | null; // BT-151 (BG-30)
  taux: number | null; // BT-152, omis pour O
  designation: string; // BT-153 (BG-31)
  periode: { debut: Jour | null; fin: Jour | null } | null; // BG-26 (BT-134, BT-135), ligne d'échéance
};
export type VentilationCanonique = {
  base: number; // BT-116
  montant: number; // BT-117
  categorie: string; // BT-118
  taux: number | null; // BT-119, omis pour O
  motifTexte: string | null; // BT-120
  motifCode: string | null; // BT-121
};
export type ModeleCanonique = {
  numero: string | null; // BT-1 (absent d'un brouillon)
  dateEmission: Jour; // BT-2
  codeType: '380' | '381'; // BT-3
  devise: 'EUR'; // BT-5
  exigibiliteDebits: boolean; // BT-8 posé (option pour les débits, catégorie S ou M) ; code par syntaxe à FE-3
  dateEcheance: Jour | null; // BT-9
  referenceAchat: string | null; // BT-13
  cadre: string | null; // BT-23 : catégorie d'opération suivie de « 1 »
  notes: { code: 'PMT' | 'PMD' | 'AAB'; texte: string }[]; // BG-1
  factureAnterieure: { numero: string | null; date: Jour | null } | null; // BG-3 (BT-25, BT-26), avoir
  vendeur: { // BG-4
    raisonSociale: string | null; // BT-27
    nomCommercial: string | null; // BT-28
    siret: string | null; // BT-29 (schéma 0009, à FE-3)
    siren: string | null; // BT-30
    tvaIntra: string | null; // BT-31, omis s'il existe une ligne O
    adresseElectronique: string | null; // BT-34
    adresse: AdresseCanonique; // BG-5 (BT-35, BT-36, BT-37, BT-38, BT-40)
  } | null;
  acheteur: { // BG-7
    raisonSociale: string | null; // BT-44
    siret: string | null; // BT-46
    siren: string | null; // BT-47
    tvaIntra: string | null; // BT-48, omis s'il existe une ligne O
    adresseElectronique: string | null; // BT-49
    adresse: AdresseCanonique; // BG-8 (BT-50, BT-51, BT-52, BT-53, BT-55)
  };
  livraison: { // BG-13
    datePrestation: Jour | null; // BT-72
    periode: { debut: Jour; fin: Jour } | null; // BG-14 (BT-73, BT-74)
    lieu: AdresseCanonique | null; // BG-15 (BT-75, BT-76, BT-77, BT-78, BT-80)
    lieuTexte: string | null; // chantier d'un particulier : texte, sans BT-80 (BR-57), hors du circuit électronique
  };
  paiement: { moyen: string; iban: string | null; bic: string | null } | null; // BG-16 (BT-81 valeur d'Iris ; BG-17 BT-84, BT-86)
  totaux: { // BG-22, copiés
    sommeLignes: number; // BT-106 (aucune remise ni charge de document dans Iris)
    totalHt: number; // BT-109
    totalTva: number; // BT-110
    totalTtc: number; // BT-112
    netAPayer: number; // BT-115 (Iris n'enregistre aucun paiement avant l'émission)
  };
  ventilation: VentilationCanonique[] | null; // BG-23 ; null : non copiable (R-D)
  lignes: LigneCanonique[]; // BG-25
  // Contexte d'Iris, hors norme : ce que la liste des données obligatoires et le signal lisent en plus.
  contexte: { typeClient: string | null; origine: string; optionDebits: string | null; mentionsPresentes: boolean; brouillon: boolean };
};

export const CATEGORIE_HORS_CHAMP = 'O';
const CATEGORIES_AVEC_MOTIF = ['E', 'AE', 'K', 'G', 'O']; // BR-E-10, BR-AE-10, BR-IC-10, BR-G-10, BR-O-10
// Catégorie de TVA d'une ligne (report de FE-2b-1) : S pour un taux positif ; pour une ligne à 0 %, celle de son cas (copie
// figée ou préfiguration) ; sinon inconnue.
const categorieLigne = (ligne: SourceLigne): string | null => (ligne.tauxTva > 0 ? 'S' : ligne.tvaCategorie ?? null);
const adresse = (source: SourceAdresse): AdresseCanonique => ({
  ligne1: texte(source.adresse), ligne2: texte(source.complementAdresse), ville: texte(source.ville), codePostal: texte(source.codePostal), codePays: texte(source.codePays),
});

function ligneCanonique(ligne: SourceLigne): LigneCanonique {
  const categorie = categorieLigne(ligne);
  // R-A : prix brut et remise copiés de l'échéance facturée (remiseHt = montantBaseHt − montantHt par construction).
  const remisee = ligne.echeance && ligne.echeance.remiseHt > 0 ? ligne.echeance : null;
  return {
    rang: ligne.ordre + 1,
    quantite: ligne.quantite,
    codeUnite: ligne.uniteCode,
    montantNet: ligne.totalHt,
    prixNet: ligne.prixUnitaireHt,
    remisePrix: remisee ? remisee.remiseHt : null,
    prixBrut: remisee ? remisee.montantBaseHt : null,
    categorie,
    taux: categorie === CATEGORIE_HORS_CHAMP ? null : ligne.tauxTva,
    designation: ligne.designation,
    periode: ligne.echeance ? { debut: ligne.echeance.debut, fin: ligne.echeance.fin } : null,
  };
}

// R-D : une entrée par taux de la ventilation figée, avec la catégorie unique de ses lignes ; null (manque BG-23) si la
// pièce n'a pas de ventilation, si un taux réunit plusieurs catégories ou une ligne sans catégorie, ou si une ligne porte un
// taux absent de la ventilation. Jamais dérivée ni répartie (règle 4 ; ventilationFacture, qui recalcule, n'est pas lue).
function ventilationCanonique(source: SourcePiece): VentilationCanonique[] | null {
  if (!source.ventilation.length) return null;
  const taux = new Set(source.ventilation.map((v) => v.tauxTva));
  if (source.lignes.some((l) => !taux.has(l.tauxTva))) return null;
  const entrees: VentilationCanonique[] = [];
  for (const v of [...source.ventilation].sort((a, b) => b.tauxTva - a.tauxTva)) {
    const lignes = source.lignes.filter((l) => l.tauxTva === v.tauxTva);
    const categories = new Set(lignes.map(categorieLigne));
    if (categories.size !== 1 || categories.has(null)) return null;
    const categorie = [...categories][0]!;
    const motif = lignes.find((l) => l.tvaMotifCode || l.tvaMotifTexte) ?? null;
    entrees.push({
      base: v.totalHt, montant: v.totalTva, categorie, taux: categorie === CATEGORIE_HORS_CHAMP ? null : v.tauxTva,
      motifTexte: motif?.tvaMotifTexte ?? null, motifCode: motif?.tvaMotifCode ?? null,
    });
  }
  return entrees;
}

// Notes BG-1 depuis la version des mentions légales de la pièce (un avoir porte celle de sa facture) : PMT indemnité
// forfaitaire (sauf pour un particulier, comme le PDF : indemniteImprimee, ./enTete.ts), PMD pénalités, AAB escompte.
function notes(source: SourcePiece): ModeleCanonique['notes'] {
  const m = source.mentions;
  if (!m) return [];
  const particulier = source.acheteur.typeClient === TYPE_CLIENT_PARTICULIER;
  const candidates: Array<['PMT' | 'PMD' | 'AAB', string | null]> = [['PMT', particulier ? null : m.indemniteForfaitaire], ['PMD', m.penalites], ['AAB', m.escompte]];
  return candidates.flatMap(([code, valeur]) => (texte(valeur) ? [{ code, texte: texte(valeur)! }] : []));
}

export function modeleCanonique(source: SourcePiece, options: { brouillon: boolean }): ModeleCanonique {
  const lignes = [...source.lignes].sort((a, b) => a.ordre - b.ordre).map(ligneCanonique);
  const horsChamp = lignes.some((l) => l.categorie === CATEGORIE_HORS_CHAMP); // BR-O-02 : ni BT-31, ni BT-48
  const categorie = source.categorieOperation;
  const v = source.vendeur;
  const a = source.acheteur;
  const avoir = source.type === 'AVOIR';
  return {
    numero: source.numero,
    dateEmission: source.dateEmission,
    codeType: avoir ? '381' : '380',
    devise: 'EUR',
    // EX-15 et BR-FR-MAP-03 : obligatoire pour une facture de services (S) ou double (M), si la société a opté ; jamais pour B.
    exigibiliteDebits: source.optionDebits === 'OUI' && (categorie === 'S' || categorie === 'M'),
    dateEcheance: source.dateEcheance,
    referenceAchat: texte(source.referenceAchat),
    // BR-FR-08 : dépôt simple, chiffre « 1 » : Iris n'enregistre aucun paiement avant l'émission ; l'acompte constaté sur un
    // devis relève de FE-12 (avis du 14-12-2026 sur le cadrage, P-8 ; cadrage v3, § 7).
    cadre: categorie ? `${categorie}1` : null,
    notes: notes(source),
    factureAnterieure: avoir && source.factureOrigine ? { numero: source.factureOrigine.numero, date: source.factureOrigine.dateEmission } : null,
    vendeur: v ? {
      raisonSociale: texte(v.raisonSociale), nomCommercial: texte(v.nomCommercial), siret: texte(v.siret), siren: texte(v.siren),
      tvaIntra: horsChamp ? null : texte(v.tvaIntra), adresseElectronique: texte(v.adresseReceptionStatuts), adresse: adresse(v),
    } : null,
    acheteur: {
      raisonSociale: texte(a.raisonSociale), siret: texte(a.siret), siren: texte(a.siren), tvaIntra: horsChamp ? null : texte(a.tvaIntra),
      adresseElectronique: texte(a.adresseFacturationElectronique), adresse: adresse(a),
    },
    livraison: {
      datePrestation: source.datePrestation,
      periode: source.periodeDebut && source.periodeFin ? { debut: source.periodeDebut, fin: source.periodeFin } : null,
      lieu: texte(source.lieu.adresse) ? adresse(source.lieu) : null,
      lieuTexte: texte(source.lieu.texte),
    },
    paiement: source.paiement.moyen ? { moyen: source.paiement.moyen, iban: texte(source.paiement.iban), bic: texte(source.paiement.bic) } : null,
    totaux: { sommeLignes: source.totalHt, totalHt: source.totalHt, totalTva: source.totalTva, totalTtc: source.totalTtc, netAPayer: source.totalTtc },
    ventilation: ventilationCanonique(source),
    lignes,
    contexte: { typeClient: a.typeClient, origine: source.origine, optionDebits: source.optionDebits, mentionsPresentes: source.mentions !== null, brouillon: options.brouillon },
  };
}

// --- Données obligatoires manquantes ---
// Qui complète la donnée (texte du signal) ; choix par défaut, à confirmer.
export const A_COMPLETER = {
  CLIENT: 'fiche du client',
  SOCIETE: 'réglages de la société (super administrateur)',
  MENTIONS: 'mentions légales (administration)',
  CAS_TVA: '« TVA à 0 % et unités » (administration)',
  UNITES: 'unités des lignes du brouillon et leur correspondance (« TVA à 0 % et unités », administration)',
  BROUILLON: 'brouillon de la facture',
  AFFAIRE: 'site de l’intervention ou du contrat de maintenance',
} as const;
export type Manque = { bt: string; libelle: string; aCompleter: string; refusEmission: boolean };

const ORIGINE_ECHEANCE = 'CONTRAT_RECURRENT';
const TYPE_CLIENT_B2B_FRANCE = 'B2B_FRANCE';
const TYPE_CLIENT_B2B_UE = 'B2B_UE';
export function desLignes(rangs: number[]): string {
  if (rangs.length === 1) return `de la ligne ${rangs[0]}`;
  return `des lignes ${rangs.slice(0, -1).join(', ')} et ${rangs[rangs.length - 1]}`;
}

// Liste ordonnée (ordre d'EX-19) des données obligatoires absentes d'une pièce, chacune avec son identifiant, son libellé
// français et qui la complète. Sur un brouillon, une donnée dont l'émission est déjà refusée ailleurs est marquée
// (refusEmission) : identité de la société (CHAMPS_IDENTITE_OBLIGATOIRES), identité du client (exigerIdentiteClient, SIREN
// de FE-2d-2), version publiée des mentions légales, ligne à 0 % sans cas (FE-2d-1), option pour les débits et escompte
// d'une facture d'échéance (controlerEtFigerEcheance), catégorie d'opération (lot RI-2/C, refus toujours actif de
// ./controleFactureElectronique.ts) ; la liste ne duplique aucun refus. Statuts tirés de l'avis du
// 14-12-2026 sur le cadrage : BT-72, BG-14, BG-15, BT-86 et le bloc BG-16 ne sont jamais des manques, sauf pour une ligne K
// (R-C) ; BT-48 selon R-B ; BG-23 selon R-D.
export function donneesObligatoiresManquantes(m: ModeleCanonique): Manque[] {
  const { typeClient, origine, optionDebits, mentionsPresentes, brouillon } = m.contexte;
  const manques: Manque[] = [];
  const ajouter = (bt: string, libelle: string, aCompleter: string, refus = false) => manques.push({ bt, libelle, aCompleter, refusEmission: brouillon && refus });
  const particulier = typeClient === TYPE_CLIENT_PARTICULIER;
  const echeance = origine === ORIGINE_ECHEANCE;
  const categories = new Set(m.lignes.map((l) => l.categorie));
  const horsChamp = categories.has(CATEGORIE_HORS_CHAMP);
  const k = categories.has('K');
  const ae = categories.has('AE');

  // En-tête
  if (!brouillon && !m.numero) ajouter('BT-1', 'numéro de la pièce', A_COMPLETER.BROUILLON);
  const categorieOperation = m.cadre ? m.cadre[0] : null;
  if (!categorieOperation) ajouter('BT-23', 'catégorie d’opération', A_COMPLETER.BROUILLON, true);
  // EX-15 : un manque si la catégorie vaut S, M ou est inconnue, jamais pour B (avis, P-9).
  if (optionDebits !== 'OUI' && optionDebits !== 'NON' && categorieOperation !== 'B') ajouter('BT-8', 'option pour les débits', A_COMPLETER.SOCIETE, echeance);
  // Notes (EX-17)
  const codesNotes = new Set(m.notes.map((n) => n.code));
  if (!particulier && !codesNotes.has('PMT')) ajouter('note PMT', 'indemnité forfaitaire pour frais de recouvrement', A_COMPLETER.MENTIONS, !mentionsPresentes);
  if (!codesNotes.has('PMD')) ajouter('note PMD', 'pénalités de retard', A_COMPLETER.MENTIONS, !mentionsPresentes);
  if (!codesNotes.has('AAB')) ajouter('note AAB', 'conditions d’escompte', A_COMPLETER.MENTIONS, !mentionsPresentes || echeance);
  // Facture antérieure (EX-21)
  if (m.codeType === '381' && !m.factureAnterieure?.numero) ajouter('BG-3', 'facture d’origine', A_COMPLETER.BROUILLON);

  // Vendeur
  const v = m.vendeur;
  if (!v) ajouter('BG-4', 'identité de la société', A_COMPLETER.SOCIETE, true);
  else {
    if (!v.raisonSociale) ajouter('BT-27', 'raison sociale de la société', A_COMPLETER.SOCIETE, true);
    if (!v.siren) ajouter('BT-30', 'SIREN de la société', A_COMPLETER.SOCIETE);
    // BR-S-02, BR-Z-02, BR-E-02, BR-AE-02, BR-IC-02, BR-G-02 ; jamais pour O (BR-O-02).
    if (!horsChamp && m.lignes.length && !v.tvaIntra) ajouter('BT-31', 'numéro de TVA intracommunautaire de la société', A_COMPLETER.SOCIETE);
    if (!v.adresseElectronique) ajouter('BT-34', 'adresse de réception des statuts de la société', A_COMPLETER.SOCIETE);
    if (!v.adresse.ligne1) ajouter('BT-35', 'adresse de la société', A_COMPLETER.SOCIETE, true);
    if (!v.adresse.ville) ajouter('BT-37', 'ville de la société', A_COMPLETER.SOCIETE, true);
    if (!v.adresse.codePostal) ajouter('BT-38', 'code postal de la société', A_COMPLETER.SOCIETE, true);
    if (!v.adresse.codePays) ajouter('BT-40', 'pays de la société', A_COMPLETER.SOCIETE);
  }

  // Acheteur
  const a = m.acheteur;
  if (!a.raisonSociale) ajouter('BT-44', particulier ? 'nom complet du client' : 'raison sociale du client', A_COMPLETER.CLIENT, true);
  if (sirenExige(typeClient) && !a.siren) ajouter('BT-47', 'SIREN du client', A_COMPLETER.CLIENT, true);
  // R-B : BT-48 pour une ligne K (BR-IC-02) ou une ligne AE d'un client « B2B UE » ; sinon, pour AE, BT-48 ou BT-47 (BR-AE-02).
  if (!horsChamp && !a.tvaIntra && (k || (ae && typeClient === TYPE_CLIENT_B2B_UE))) ajouter('BT-48', 'numéro de TVA intracommunautaire du client', A_COMPLETER.CLIENT);
  // Sans doublon (N-1 de l'avis sur #894, #895) : un SIREN déjà listé manquant (BT-47) couvre cette cause.
  else if (!horsChamp && ae && !a.tvaIntra && !a.siren && !manques.some((x) => x.bt === 'BT-47')) ajouter('BT-48 ou BT-47', 'numéro de TVA intracommunautaire ou SIREN du client', A_COMPLETER.CLIENT);
  if (typeClient === TYPE_CLIENT_B2B_FRANCE && !a.adresseElectronique) ajouter('BT-49', 'adresse électronique de facturation du client', A_COMPLETER.CLIENT);
  if (!a.adresse.ligne1 || !a.adresse.codePostal || !a.adresse.ville) ajouter('BG-8', 'adresse de facturation du client', A_COMPLETER.CLIENT, true);
  if (!a.adresse.codePays) ajouter('BT-55', 'pays du site de facturation du client', A_COMPLETER.CLIENT);

  // Livraison intracommunautaire (R-C : BR-IC-11, BR-IC-12)
  if (k) {
    if (!m.livraison.datePrestation && !m.livraison.periode) ajouter('BT-72 ou BG-14', 'date de la prestation ou période', A_COMPLETER.BROUILLON);
    if (!m.livraison.lieu?.codePays) ajouter('BT-80', 'pays du lieu de livraison', A_COMPLETER.AFFAIRE);
  }

  // Paiement : BT-84 pour un virement (BR-61) ; le bloc lui-même est facultatif.
  if (m.paiement?.moyen === MOYEN_PAIEMENT_VIREMENT && !m.paiement.iban) ajouter('BT-84', 'IBAN de la société', A_COMPLETER.SOCIETE);

  // Ventilation (R-D) et motif d'exonération. Une ligne sans catégorie rend aussi BG-23 non copiable : la cause est alors
  // listée une fois, par BT-151 (N2 du contrôle de cohérence de #894, #895).
  const sansCategorie = m.lignes.filter((l) => !l.categorie).map((l) => l.rang);
  if (m.lignes.length && !m.ventilation && !sansCategorie.length) ajouter('BG-23', 'ventilation de la TVA par catégorie', A_COMPLETER.BROUILLON);
  if (m.ventilation?.some((e) => CATEGORIES_AVEC_MOTIF.includes(e.categorie) && !e.motifCode && !e.motifTexte)) ajouter('BT-120 ou BT-121', 'motif d’exonération de la TVA', A_COMPLETER.CAS_TVA);

  // Lignes, groupées par donnée
  const sansUnite = m.lignes.filter((l) => !l.codeUnite).map((l) => l.rang);
  if (sansUnite.length) ajouter('BT-130', `code d’unité ${desLignes(sansUnite)}`, A_COMPLETER.UNITES);
  if (sansCategorie.length) ajouter('BT-151', `catégorie de TVA ${desLignes(sansCategorie)}`, A_COMPLETER.BROUILLON, true);
  return manques;
}

// --- RI-1 (avis de l'expert-comptable sur #888, correctif 1 ; R-B de l'avis du 14-12-2026 sur le cadrage de FE-2d-3a) ---
// Pièce sans numéro de TVA du client (BT-48) qui porte une ligne K (livraison intracommunautaire), quel que soit le type de
// client, ou une ligne AE d'un client « B2B UE » : signal sur le brouillon (./signalFactureElectronique.ts) et refus de
// l'émission (./controleFactureElectronique.ts).
// RI-1/K (lot FE-2d-3c) : réponse de Nelson du 14-12-2026 (19:25:40 UTC) à la carte posée à 16:27:34 UTC, option « Oui,
// toute ligne K » ; source : avis de l'expert-comptable sur #896,
// BOI-TVA-DECLA-30-20-20-30 § 50 (numéro de l'acquéreur pour toute livraison intracommunautaire). Avant RI-1/K : client
// « B2B UE » seul, pour K comme pour AE.
export function ri1Manquant(m: ModeleCanonique): boolean {
  const k = m.lignes.some((l) => l.categorie === 'K');
  const ae = m.lignes.some((l) => l.categorie === 'AE');
  if (!k && !(ae && m.contexte.typeClient === TYPE_CLIENT_B2B_UE)) return false;
  return donneesObligatoiresManquantes(m).some((x) => x.bt === 'BT-48');
}

// Catégorie d'opération (BT-23) absente de la pièce telle qu'elle serait figée (lot RI-2/C) : sur un brouillon, ni choix ni
// proposition d'après les lignes (categorieALEmission, ./enTete.ts) ; sur une pièce émise, la copie.
export function categorieManquante(m: ModeleCanonique): boolean {
  return !m.cadre;
}

// --- Écarts du format (lot FE-2d-3b), refusés avec les manques quand le contrôle de la société est activé ---
// - BR-CO-17 : la TVA d'une entrée de BG-23 qui porte un taux (BT-117) s'écarte de plus de 0,01 € de base × taux (BT-116 ×
//   BT-119 / 100, arrondi au centime « moitié vers le haut », comme tvaDuTaux) : réponse de Nelson du 14-12-2026 à la carte
//   « Comparer la TVA recalculée avant le numéro, avec une tolérance d'un centime ? », option « Comparer, tolérance 0,01 € »
//   (conséquence affichée : « une TVA par taux qui s'écarte de plus de 0,01 € de base × taux est refusée avant le numéro ») ;
//   un écart de 0,01 € exactement est admis. Aucun montant n'est changé : la TVA figée reste celle de la pièce. La liaison
//   UBL 1.3.17 de la norme tolère moins d'une unité : la règle d'Iris est plus stricte (avis sur #894).
// - BR-O-11 et BR-O-12 : une pièce qui porte la catégorie O (hors champ) ne porte aucune autre entrée de BG-23 ni aucune
//   ligne d'une autre catégorie.
export type Ecart = { bt: string; libelle: string };
const enCentimes = (montant: number) => Math.round(montant * 100);
const tauxLisible = (taux: number) => `${String(taux).replace('.', ',')} %`;
export function ecartsDuFormat(m: ModeleCanonique): Ecart[] {
  const ecarts: Ecart[] = [];
  for (const entree of m.ventilation ?? []) {
    if (entree.taux === null) continue;
    const attendue = tvaDuTaux([{ totalHt: entree.base, tauxTva: entree.taux }], entree.taux);
    if (Math.abs(enCentimes(entree.montant) - enCentimes(attendue)) > 1) {
      ecarts.push({ bt: 'BR-CO-17', libelle: `TVA du taux de ${tauxLisible(entree.taux)} (BT-117) différente de plus de 0,01 € de la base multipliée par le taux` });
    }
  }
  const ventilationO = (m.ventilation ?? []).some((e) => e.categorie === CATEGORIE_HORS_CHAMP);
  if (ventilationO && (m.ventilation ?? []).length > 1) ecarts.push({ bt: 'BR-O-11', libelle: 'catégorie hors champ (O) mêlée à une autre catégorie de TVA dans la ventilation' });
  if (ventilationO && m.lignes.some((l) => l.categorie !== CATEGORIE_HORS_CHAMP)) ecarts.push({ bt: 'BR-O-12', libelle: 'catégorie hors champ (O) mêlée à des lignes d’une autre catégorie de TVA' });
  return ecarts;
}

// --- Adaptateur d'une pièce émise (facture ou avoir) : ses copies figées, sans lecture de la fiche ni de la société ---
const nombre = (valeur: unknown) => Number(valeur);
export const SELECTION_PIECE_EMISE = {
  id: true, type: true, statut: true, numero: true, origine: true, dateEmission: true, dateEcheance: true, referenceAchat: true,
  categorieOperation: true, optionDebitsEmission: true, datePrestation: true, periodeDebut: true, periodeFin: true,
  totalHt: true, totalTva: true, totalTtc: true, clientRaisonSociale: true,
  clientTypeClient: true, clientSiren: true, clientSiret: true, clientTvaIntra: true, clientAdresseFacturationElectronique: true,
  clientSiteAdresse: true, clientSiteComplementAdresse: true, clientSiteCodePostal: true, clientSiteVille: true, clientSiteCodePays: true,
  lieuExecutionAdresse: true, lieuExecutionComplementAdresse: true, lieuExecutionCodePostal: true, lieuExecutionVille: true, lieuExecutionCodePays: true, lieuExecutionTexte: true,
  paiementMoyenAttendu: true, paiementIban: true, paiementBic: true,
  identiteEmetteur: { select: { raisonSociale: true, nomCommercial: true, siret: true, siren: true, tvaIntra: true, adresseReceptionStatuts: true, adresse: true, codePostal: true, ville: true, codePays: true } },
  mentionsLegalesVersion: { select: { penalites: true, escompte: true, indemniteForfaitaire: true } },
  factureOrigine: { select: { numero: true, dateEmission: true } },
  lignes: { select: { ordre: true, designation: true, quantite: true, prixUnitaireHt: true, totalHt: true, tauxTva: true, uniteCode: true, tvaCategorie: true, tvaMotifCode: true, tvaMotifTexte: true, echeanceFacturee: { select: { montantBaseHt: true, remiseHt: true, montantHt: true, debut: true, fin: true } }, engagementRestant: { select: { montantBaseHt: true, remiseHt: true, montantHt: true, debut: true, fin: true } } } },
  ventilationTva: { select: { tauxTva: true, totalHt: true, totalTva: true } },
} satisfies Prisma.FactureSelect;
export type PieceEmiseLue = Prisma.FactureGetPayload<{ select: typeof SELECTION_PIECE_EMISE }>;

type CopieLigneSource = { montantBaseHt: unknown; remiseHt: unknown; montantHt: unknown; debut: Date; fin: Date };
// Copie d'échéance, ou ligne du registre de l'engagement restant (lot K-3a-3a) : base, remise et période de la ligne.
export function sourceLignes(lignes: Array<{ ordre: number; designation: string; quantite: unknown; prixUnitaireHt: unknown; totalHt: unknown; tauxTva: unknown; echeanceFacturee: CopieLigneSource | null; engagementRestant?: CopieLigneSource | null }>, copies: (index: number) => Pick<SourceLigne, 'uniteCode' | 'tvaCategorie' | 'tvaMotifCode' | 'tvaMotifTexte'>): SourceLigne[] {
  return lignes.map((l, index) => {
    const copie = l.echeanceFacturee ?? l.engagementRestant ?? null;
    return {
      ordre: l.ordre, designation: l.designation, quantite: nombre(l.quantite), prixUnitaireHt: nombre(l.prixUnitaireHt), totalHt: nombre(l.totalHt), tauxTva: nombre(l.tauxTva),
      ...copies(index),
      echeance: copie ? {
        montantBaseHt: nombre(copie.montantBaseHt), remiseHt: nombre(copie.remiseHt), montantHt: nombre(copie.montantHt),
        debut: jourIso(copie.debut), fin: jourIso(copie.fin),
      } : null,
    };
  });
}
export const sourceVentilation = (lignes: Array<{ tauxTva: unknown; totalHt: unknown; totalTva: unknown }>) => lignes.map((v) => ({ tauxTva: nombre(v.tauxTva), totalHt: nombre(v.totalHt), totalTva: nombre(v.totalTva) }));

export function sourcePieceEmise(f: PieceEmiseLue): SourcePiece {
  return {
    type: f.type, numero: f.numero, origine: f.origine,
    dateEmission: jourIso(f.dateEmission)!, dateEcheance: jourIso(f.dateEcheance), referenceAchat: f.referenceAchat, categorieOperation: f.categorieOperation, optionDebits: f.optionDebitsEmission,
    datePrestation: jourIso(f.datePrestation), periodeDebut: jourIso(f.periodeDebut), periodeFin: jourIso(f.periodeFin),
    totalHt: nombre(f.totalHt), totalTva: nombre(f.totalTva), totalTtc: nombre(f.totalTtc),
    vendeur: f.identiteEmetteur ? { ...f.identiteEmetteur, complementAdresse: null } : null,
    acheteur: {
      raisonSociale: f.clientRaisonSociale, typeClient: f.clientTypeClient, siren: f.clientSiren, siret: f.clientSiret, tvaIntra: f.clientTvaIntra,
      adresseFacturationElectronique: f.clientAdresseFacturationElectronique,
      adresse: f.clientSiteAdresse, complementAdresse: f.clientSiteComplementAdresse, codePostal: f.clientSiteCodePostal, ville: f.clientSiteVille, codePays: f.clientSiteCodePays,
    },
    lieu: {
      adresse: f.lieuExecutionAdresse, complementAdresse: f.lieuExecutionComplementAdresse, codePostal: f.lieuExecutionCodePostal, ville: f.lieuExecutionVille,
      codePays: f.lieuExecutionCodePays, texte: f.lieuExecutionTexte,
    },
    paiement: { moyen: f.paiementMoyenAttendu, iban: f.paiementIban, bic: f.paiementBic },
    mentions: f.mentionsLegalesVersion,
    factureOrigine: f.factureOrigine ? { numero: f.factureOrigine.numero, dateEmission: jourIso(f.factureOrigine.dateEmission) } : null,
    ventilation: sourceVentilation(f.ventilationTva),
    lignes: sourceLignes(f.lignes, (index) => {
      const l = f.lignes[index];
      return { uniteCode: l.uniteCode, tvaCategorie: l.tvaCategorie, tvaMotifCode: l.tvaMotifCode, tvaMotifTexte: l.tvaMotifTexte };
    }),
  };
}

// Modèle d'une pièce émise, lu de ses copies figées ; null pour un brouillon, un brouillon abandonné (lot CR-S2) ou une pièce
// inconnue (un brouillon n'a qu'une préfiguration, jamais rendue par l'API). Aucun consommateur dans l'API avant FE-3.
export async function lireModeleCanonique(db: Prisma.TransactionClient | PrismaClient, factureId: string): Promise<ModeleCanonique | null> {
  const piece = await db.facture.findUnique({ where: { id: factureId }, select: SELECTION_PIECE_EMISE });
  if (!piece || piece.statut === 'BROUILLON' || piece.statut === 'ABANDONNEE') return null;
  return modeleCanonique(sourcePieceEmise(piece), { brouillon: false });
}
