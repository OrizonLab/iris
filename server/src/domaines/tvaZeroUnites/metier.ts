import {
  CATEGORIES_TVA_CAS, CODES_UNITE, CODES_VATEX_AVOIRS_SEULS, CODES_VATEX_CAS, PAIRES_VATEX_CATEGORIE,
} from '../../commun/listesFacturationElectronique';
import { TAUX_TVA_FRANCAIS, tauxFr } from '../../commun/tva';

// Cas de TVA à 0 % et correspondance des unités (lot FE-2b-1 ; cadrage FE-2b v3 du 13-12-2026, § 4.2 à § 4.4 ; réponses
// Q5 A et Q6 A de Nelson du 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 13-12-2026). Les deux
// listes sont vides à l'installation et se saisissent par l'administration : aucun cas, aucun code d'unité, aucun motif ni
// aucune mention n'est écrit ici. Le fichier ne garde que les règles de la norme et les choix de l'avis, contrôlés à la
// saisie d'un cas.
//
// Règles de la norme (règle permanente 1 : règles fiscales, gardées dans le code ; aussi posées par les CHECK de la
// migration 20261213120000_lignes_unite_cas_tva_zero) :
//   - catégories d'un cas : BR-FR-15 moins S, qui exige un taux non nul (BR-S-5) : CATEGORIES_TVA_CAS ;
//   - Z ne porte aucun motif (BR-Z-10, profil EN16931) ; E, AE, K, G et O en exigent un (BR-E-10, BR-AE-10, BR-IC-10,
//     BR-G-10, BR-O-10) ;
//   - K, G et O n'admettent que le code dont BR-IC-10, BR-G-10 et BR-O-10 imposent le sens : celui que la liste VATEX de
//     l'annexe A leur réserve (PAIRES_VATEX_CATEGORIE).
// Choix par défaut de l'avis, à confirmer, tenus par l'API seule pour changer sans migration (cadrage, § 4.2) :
//   - N-1 : hors Z, le code VATEX et le texte du motif sont tous deux exigés ;
//   - N-2 : un code réservé à une catégorie (paires sourcées dans l'annexe A) ne s'accepte qu'avec elle ; la mention d'un
//     cas AE contient « Autoliquidation », casse comprise (M-15) ;
//   - N-3 : les codes réservés aux avoirs (VATEX-FR-CNWVAT) sont refusés : CODES_VATEX_CAS les écarte ;
//   - N-11 de l'avis sur le code de FE-2b-1 (13-12-2026) : AE n'admet que les codes qui signifient l'autoliquidation
//     (BR-AE-10 : VATEX-EU-AE et VATEX-FR-AE), et E les refuse ; VATEX-FR-FRANCHISE ne s'accepte donc qu'avec E
//     (BR-FR-CO-16). Choix par défaut, à confirmer, sans effet sur un montant.

export const CATEGORIE_SANS_MOTIF = 'Z';
export const CATEGORIES_A_CODE_IMPOSE: readonly string[] = ['K', 'G', 'O'];
export const CATEGORIE_AUTOLIQUIDATION = 'AE';
export const MOT_MENTION_AUTOLIQUIDATION = 'Autoliquidation';
export const CODES_VATEX_AUTOLIQUIDATION: readonly string[] = ['VATEX-EU-AE', 'VATEX-FR-AE'];

// Libellés des catégories (cadrage, § 8, contrôle C4) : affichés suivis du code, jamais le code seul. Le client en garde une
// copie, comparée à celle-ci par un test (FE-2b-2), comme les pays.
export const LIBELLES_CATEGORIES_CAS: Readonly<Record<string, string>> = {
  E: 'Exonération',
  AE: 'Autoliquidation',
  K: 'Livraison intracommunautaire',
  G: 'Export',
  O: 'Hors champ',
  Z: 'Taux zéro',
};
export const libelleCategorie = (categorie: string) => `${LIBELLES_CATEGORIES_CAS[categorie] ?? categorie} (${categorie})`;

// Codes VATEX admis pour un cas d'une catégorie : aucun pour Z ; pour K, G et O, le seul code que l'annexe A leur réserve ;
// pour AE, les deux codes de l'autoliquidation (N-11) ; pour E, les codes admis pour un cas, moins ceux que l'annexe A
// réserve à une autre catégorie et ceux de l'autoliquidation.
export function codesVatexAdmis(categorie: string): string[] {
  if (!CATEGORIES_TVA_CAS.includes(categorie) || categorie === CATEGORIE_SANS_MOTIF) return [];
  if (CATEGORIES_A_CODE_IMPOSE.includes(categorie)) return CODES_VATEX_CAS.filter((code) => PAIRES_VATEX_CATEGORIE[code] === categorie);
  if (categorie === CATEGORIE_AUTOLIQUIDATION) return CODES_VATEX_CAS.filter((code) => CODES_VATEX_AUTOLIQUIDATION.includes(code));
  return CODES_VATEX_CAS.filter((code) => (PAIRES_VATEX_CATEGORIE[code] === undefined || PAIRES_VATEX_CATEGORIE[code] === categorie)
    && !CODES_VATEX_AUTOLIQUIDATION.includes(code));
}

// Listes rendues à l'administration (GET /api/listes-officielles) : le formulaire d'un cas n'y recopie aucune règle.
export function listesOfficielles() {
  return {
    codesUnite: CODES_UNITE,
    codesVatex: CODES_VATEX_CAS,
    paires: PAIRES_VATEX_CATEGORIE,
    categories: CATEGORIES_TVA_CAS.map((code) => ({
      code, libelle: LIBELLES_CATEGORIES_CAS[code], motifExige: code !== CATEGORIE_SANS_MOTIF, codesVatex: codesVatexAdmis(code),
      mentionContient: code === CATEGORIE_AUTOLIQUIDATION ? MOT_MENTION_AUTOLIQUIDATION : null,
    })),
  };
}

export class SaisieReglageInvalide extends Error {}

const CARACTERE_DE_CONTROLE = /[\p{Cc}\p{Cf}]/u;
const longueur = (texte: string) => [...texte].length;

// Texte facultatif : absent, nul ou vide après nettoyage des espaces de bord → null ; sinon 1 à `max` caractères (points de
// code, comme char_length en base), sans caractère de contrôle.
function texteFacultatif(valeur: unknown, max: number, refus: string): string | null {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string') throw new SaisieReglageInvalide(refus);
  const texte = valeur.trim();
  if (!texte) return null;
  if (longueur(texte) > max || CARACTERE_DE_CONTROLE.test(texte)) throw new SaisieReglageInvalide(refus);
  return texte;
}
function texteObligatoire(valeur: unknown, max: number, refus: string): string {
  const texte = texteFacultatif(valeur, max, refus);
  if (texte === null) throw new SaisieReglageInvalide(refus);
  return texte;
}

// --- Unité d'une ligne et d'une correspondance ---
// Même borne que l'unité d'une ligne de devis (devis/metier.ts) : texte nettoyé des espaces de bord, 40 caractères au plus
// (longueur JavaScript, comme le devis), sinon nul ; ici sans caractère de contrôle. La comparaison avec la correspondance
// porte sur ce texte exact, majuscules comprises (M-4).
export const UNITE_MAX = 40;
export const REFUS_UNITE = 'Unité invalide : 40 caractères au plus, sans caractère de contrôle.';
export function lireUnite(valeur: unknown, refus = REFUS_UNITE): string | null {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string') throw new SaisieReglageInvalide(refus);
  const unite = valeur.trim();
  if (!unite) return null;
  if (unite.length > UNITE_MAX || CARACTERE_DE_CONTROLE.test(unite)) throw new SaisieReglageInvalide(refus);
  return unite;
}

export type Correspondance = { unite: string; uniteCode: string };
export const CHAMPS_CORRESPONDANCE = ['unite', 'uniteCode'] as const;
export function lireCorrespondance(corps: Record<string, unknown>): Correspondance {
  const unite = lireUnite(corps.unite, 'Unité requise : 1 à 40 caractères, sans caractère de contrôle.');
  if (unite === null) throw new SaisieReglageInvalide('Unité requise : 1 à 40 caractères, sans caractère de contrôle.');
  const uniteCode = typeof corps.uniteCode === 'string' ? corps.uniteCode.trim() : '';
  if (!CODES_UNITE.includes(uniteCode)) throw new SaisieReglageInvalide('Code d’unité hors de la liste officielle (UN/ECE, recommandations 20 et 21).');
  return { unite, uniteCode };
}

// --- Cas de TVA à 0 % ---
export type ContenuCas = { libelle: string; tvaCategorie: string; tvaMotifCode: string | null; tvaMotifTexte: string | null; tvaMention: string };
export const CHAMPS_CAS = ['libelle', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention'] as const;

// Messages des catégories refusées, en français métier (lot FE-2b-2 ; #862, N2) : chaque catégorie par son libellé suivi
// du code, jamais le code seul (cadrage FE-2b v3, § 8) ; S couvre tous les taux non nuls (réponse E-4 de l'avis du
// 13-12-2026), tirés de la liste des taux français.
const enumeration = (elements: string[]) => (elements.length > 1 ? `${elements.slice(0, -1).join(', ')} ou ${elements[elements.length - 1]}` : elements.join(''));
const enumerationEt = (elements: string[]) => (elements.length > 1 ? `${elements.slice(0, -1).join(', ')} et ${elements[elements.length - 1]}` : elements.join(''));
export const REFUS_CATEGORIE_S = `La catégorie Taux non nul (S) couvre les lignes à ${enumerationEt(TAUX_TVA_FRANCAIS.filter((taux) => taux !== 0).map((taux) => `${tauxFr(taux)} %`))} : elle ne s’emploie pas pour un cas de TVA à 0 %.`;
export const REFUS_CATEGORIE_INCONNUE = `Catégorie de TVA inconnue : choisissez ${enumeration(CATEGORIES_TVA_CAS.map((code) => libelleCategorie(code)))}.`;

// Lit et contrôle le contenu d'un cas : `corps` porte les champs saisis, `courant` le cas enregistré (modification : un champ
// absent garde sa valeur).
export function lireContenuCas(corps: Record<string, unknown>, courant?: ContenuCas): ContenuCas {
  const champ = (cle: (typeof CHAMPS_CAS)[number]) => (corps[cle] === undefined && courant ? courant[cle] : corps[cle]);
  const libelle = texteObligatoire(champ('libelle'), 100, 'Libellé du cas requis : 1 à 100 caractères, sans caractère de contrôle.');
  const tvaMention = texteObligatoire(champ('tvaMention'), 500, 'Mention imprimée requise : 1 à 500 caractères, sans caractère de contrôle.');
  const tvaMotifTexte = texteFacultatif(champ('tvaMotifTexte'), 500, 'Texte du motif d’exonération : 1 à 500 caractères, sans caractère de contrôle.');
  const code = champ('tvaMotifCode');
  if (code !== undefined && code !== null && typeof code !== 'string') throw new SaisieReglageInvalide('Code VATEX invalide.');
  const tvaMotifCode = typeof code === 'string' && code.trim() ? code.trim() : null;
  const categorie = champ('tvaCategorie');
  const tvaCategorie = typeof categorie === 'string' ? categorie.trim() : '';
  if (tvaCategorie === 'S') throw new SaisieReglageInvalide(REFUS_CATEGORIE_S);
  if (!CATEGORIES_TVA_CAS.includes(tvaCategorie)) throw new SaisieReglageInvalide(REFUS_CATEGORIE_INCONNUE);
  const cas = { libelle, tvaCategorie, tvaMotifCode, tvaMotifTexte, tvaMention };
  const refus = refusContenuCas(cas);
  if (refus) throw new SaisieReglageInvalide(refus);
  return cas;
}

// Règles du motif et de la mention, sur une catégorie admise (ordre : norme, puis choix de l'avis).
export function refusContenuCas(cas: ContenuCas): string | null {
  const { tvaCategorie: categorie, tvaMotifCode: code, tvaMotifTexte: texte, tvaMention: mention } = cas;
  const nom = libelleCategorie(categorie);
  if (categorie === CATEGORIE_SANS_MOTIF) {
    return code !== null || texte !== null ? `Un cas de catégorie ${nom} ne porte aucun motif d’exonération, ni code VATEX ni texte (BR-Z-10).` : null;
  }
  if (code === null || texte === null) return `Un cas de catégorie ${nom} exige le code VATEX et le texte du motif d’exonération.`;
  if (CODES_VATEX_AVOIRS_SEULS.includes(code)) return `Le code ${code} est réservé aux avoirs : il ne s’emploie pas pour un cas de TVA à 0 %.`;
  if (!CODES_VATEX_CAS.includes(code)) return 'Code VATEX hors de la liste officielle admise pour un cas de TVA à 0 %.';
  const reservee = PAIRES_VATEX_CATEGORIE[code];
  if (reservee !== undefined && reservee !== categorie) return `Le code ${code} ne s’emploie qu’avec la catégorie ${libelleCategorie(reservee)}.`;
  if (CODES_VATEX_AUTOLIQUIDATION.includes(code) && categorie !== CATEGORIE_AUTOLIQUIDATION) {
    return `Le code ${code} ne s’emploie qu’avec la catégorie ${libelleCategorie(CATEGORIE_AUTOLIQUIDATION)}.`;
  }
  const admis = codesVatexAdmis(categorie);
  if (!admis.includes(code)) return `Un cas de catégorie ${nom} exige ${admis.length > 1 ? 'l’un des codes' : 'le code'} ${admis.join(', ')}.`;
  if (categorie === CATEGORIE_AUTOLIQUIDATION && !mention.includes(MOT_MENTION_AUTOLIQUIDATION)) {
    return `La mention d’un cas de catégorie ${nom} doit contenir « ${MOT_MENTION_AUTOLIQUIDATION} ».`;
  }
  return null;
}

export const cibleCas = (libelle: string) => `Cas de TVA à 0 % « ${libelle} »`;
export const cibleCorrespondance = (unite: string) => `Code d’unité « ${unite} »`;
