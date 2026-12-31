import { dateIsoStricte } from '../../commun/dates';
import { LIBELLES_MOYEN_REGLEMENT, MOYENS_REGLEMENT } from '../reglements/metier';
import { PREFIXES_TVA_INTRACOMMUNAUTAIRE, REFUS_CODE_PAYS, libellePays } from '../clients/pays';
import { SaisieSocieteInvalide } from './saisieSociete';

// --- Identité fiscale de la société (lot FE-1a, fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md) ---
// Contrôles de saisie de PUT /api/company pour les données de la fiche : SIREN, SIRET et TVA intracommunautaire
// contrôlés ; catégorie d'entreprise, date d'obligation, option pour les débits, adresses de réception, IBAN, BIC et moyen
// de paiement attendu. Tous facultatifs et sans valeur par défaut : la fiche ne les exige qu'à l'activation du connecteur
// (FE-4), et « Prêt à facturer » les signale sans bloquer (factures/controlesIdentiteFiscale.ts). Depuis le lot FE-2d-2
// (réponse Q4 A de Nelson du 13-12-2026, points 1 à 3) : IBAN contrôlé par son format et sa clé (ISO 13616), BIC par son
// format (ISO 9362), TVA française rapprochée du SIREN. Ni clé de Luhn, ni clé de TVA française (Q4 A ne les demande pas). Le
// régime de TVA (réponse Q2 A de Nelson du 13-12-2026) est une liste fermée de trois codes, sans valeur par défaut ; aucun
// traitement métier ne le lit encore, seul « Prêt à facturer » le signale (périodicité de l'e-reporting : FE-8).

// Code pays de la société (lot FE-2a-1, BT-40 ; réponses Q2 A et Q13 A de Nelson du 06-12-2026) : code ISO 3166-1 alpha-2 de
// la liste des sites (../clients/pays), seule source du pays de la société. Un code hors liste est refusé avec le message des
// sites (REFUS_CODE_PAYS) ; un corps qui porte encore la clé `pays`, quelle que soit sa valeur, est refusé (choix par défaut
// 2 du cadrage FE-2, à confirmer) : ignoré en silence, un libellé envoyé laisserait croire qu'il a été enregistré.
export const REFUS_PAYS_SOCIETE = 'Le champ pays n’existe plus : le pays de la société se choisit par son code (codePays).';

// Refus de saisie de la société, rendu en 400 avec son message par PUT /api/company ; toute autre erreur y répond 500. Défini
// dans saisieSociete.ts, module sans dépendance, et réexporté ici pour les modules qui l'importent de ce fichier.
export { SaisieSocieteInvalide };

export const REFUS_SIREN_SOCIETE = 'Le SIREN de la société doit contenir 9 chiffres.';
export const REFUS_SIRET_SOCIETE = 'Le SIRET de la société doit contenir 14 chiffres.';
export const REFUS_SIRET_SIREN_SOCIETE = 'Le SIRET de la société doit commencer par son SIREN (ses 9 premiers chiffres) : corrigez le SIRET ou le SIREN.';
export const REFUS_TVA_SIREN_SOCIETE = 'La TVA française de la société doit finir par son SIREN (FR, une clé de 2 caractères, puis les 9 chiffres du SIREN) : corrigez la TVA ou le SIREN.';
export const REFUS_IBAN_SOCIETE = 'L’IBAN de la société est mal formé ou sa clé est fausse : 2 lettres de pays, 2 chiffres de clé, puis le numéro de compte (15 à 34 caractères en tout).';
export const REFUS_BIC_SOCIETE = 'Le BIC de la société est mal formé : 8 ou 11 caractères, soit 4 lettres ou chiffres de l’établissement, 2 lettres du pays, 2 lettres ou chiffres de la localisation, puis, s’il y a lieu, 3 lettres ou chiffres de l’agence.';
export const REFUS_TVA_SOCIETE = 'Le numéro de TVA intracommunautaire de la société est mal formé : code d’un État membre de l’Union européenne (FR, BE, DE…) suivi de 2 à 12 chiffres ou lettres ; pour la France, FR, une clé de 2 caractères puis les 9 chiffres du SIREN.';
export const REFUS_CATEGORIE_ENTREPRISE = 'Catégorie d’entreprise inconnue : choisissez grande entreprise (GE), entreprise de taille intermédiaire (ETI), PME ou micro-entreprise (MICRO), ou laissez-la non renseignée.';
export const REFUS_REGIME_TVA = 'Régime de TVA inconnu : choisissez réel normal mensuel, réel normal trimestriel ou franchise en base, ou laissez-le non renseigné.';
export const REFUS_DATE_OBLIGATION = 'La date d’obligation d’émission électronique doit être valide au format JJ-MM-AAAA, ou vide.';
export const REFUS_OPTION_DEBITS = 'L’option pour les débits se règle par oui, non ou non renseignée.';
export const REFUS_CONTROLE_FACTURE_ELECTRONIQUE = 'Le contrôle de la facture électronique avant le numéro se règle par oui ou non.';
// Message tiré de la liste des moyens de règlement, qui reste verrouillée jusqu'au lot P3 du paramétrage
// (docs/PARAMETRAGE-CIBLE.md) : il la suit quand elle changera.
export const REFUS_MOYEN_PAIEMENT_ATTENDU = `Moyen de paiement attendu inconnu : choisissez ${MOYENS_REGLEMENT.map((moyen) => LIBELLES_MOYEN_REGLEMENT[moyen]).join(', ')}, ou laissez-le non renseigné.`;

// Catégories d'entreprise (texte de N-01, « catégorie (GE, ETI, PME, micro) », lecture confirmée par Nelson le 05-12-2026 ;
// liste fermée, choix par défaut 3 du cadrage, à confirmer). La base la garde aussi (CompanySettings_categorieEntreprise_check).
export const CATEGORIES_ENTREPRISE = ['GE', 'ETI', 'PME', 'MICRO'] as const;

// Régimes de TVA de la société (question FE-1 Q2 du 05-12-2026, liste du tableau de l'exigence EX-41 ; réponse de Nelson du
// 13-12-2026, « A » : liste fermée, sans valeur par défaut, à confirmer par le cabinet, Q-10). Règle fiscale gardée dans le code
// (règle permanente 1) ; une valeur ajoutée ou retirée passe par une petite PR, avec la contrainte CompanySettings_regimeTva_check.
// Le régime simplifié, quatrième valeur de la question, est retiré avant la fusion du lot : il est supprimé au 01-01-2027 (loi
// n° 2025-127 du 14-02-2025, art. 38, citée par BOI-RES-TVA-000253 ; réserve R-932-1 de l'avis de l'expert-comptable sur #932).
export const REGIMES_TVA = ['REEL_NORMAL_MENSUEL', 'REEL_NORMAL_TRIMESTRIEL', 'FRANCHISE_EN_BASE'] as const;

// Préfixes des numéros de TVA intracommunautaire : définis dans ../clients/pays (module sans import), avec les États membres
// qui en sont dérivés (lot FE-2d-2) ; réexportés ici pour les appelants existants.
export { PREFIXES_TVA_INTRACOMMUNAUTAIRE };

// Champs que seule l'administration lit (dérogation étroite aux règles de lecture de l'identité de la société, choix par
// défaut 2 du cadrage, à confirmer ; docs/MODELE-DROITS-COMPTES.md et docs/MODELE-DROITS-CIBLE.md).
export const CHAMPS_COORDONNEES_BANCAIRES = ['iban', 'bic'] as const;

const LONGUEUR_MAX_TEXTE = 2000;
// Séparateurs tolérés dans la saisie d'un identifiant (« 123 456 789 », « 123.456.789 », « 123-456-789 ») : retirés avant
// le contrôle, l'identifiant est enregistré en caractères seuls.
const SEPARATEURS_IDENTIFIANT = /[\s.-]/g;

const refuser = (message: string): never => { throw new SaisieSocieteInvalide(message); };

// Texte facultatif d'un champ nouveau : absent (undefined) n'est pas lu ; null, ou un texte vide après retrait des espaces
// de bord, vaut « non renseigné » ; tout autre type, ou un texte trop long, est refusé en nommant le champ.
function texteFacultatif(valeur: unknown, champ: string): string | null {
  if (valeur === null) return null;
  if (typeof valeur !== 'string' || valeur.length > LONGUEUR_MAX_TEXTE) return refuser(`Champ société invalide : ${champ}`);
  return valeur.trim() || null;
}

// SIREN de la société : 9 chiffres après retrait des séparateurs (EX-13, « SIREN 9 chiffres », BR-FR-32), sans clé de Luhn.
export function lireSirenSociete(valeur: unknown): string | null {
  const texte = texteFacultatif(valeur, 'siren');
  if (texte === null) return null;
  const siren = texte.replace(SEPARATEURS_IDENTIFIANT, '');
  return /^\d{9}$/.test(siren) ? siren : refuser(REFUS_SIREN_SOCIETE);
}

// SIRET de la société, déjà lu comme texte (vide → null) : 14 chiffres après retrait des séparateurs, enregistré en
// chiffres seuls (BR-FR-09 ; choix par défaut 5 du cadrage, à confirmer). Une valeur antérieure non conforme, renvoyée
// telle quelle par l'écran, est refusée comme une saisie.
export function normaliserSiretSociete(siret: string | null): string | null {
  if (siret === null) return null;
  const normalise = siret.replace(SEPARATEURS_IDENTIFIANT, '');
  return /^\d{14}$/.test(normalise) ? normalise : refuser(REFUS_SIRET_SOCIETE);
}

// Format d'un numéro de TVA intracommunautaire, commun à la société et aux clients (lot FE-1c, clients/metier.ts) :
// séparateurs retirés, majuscules, puis format seul (cadrage, section 3) : préfixe d'un État membre, suivi de 2 à 12
// caractères [0-9A-Z+*] ; pour la France, une clé de 2 caractères puis 9 chiffres. Ni clé de TVA française, ni cohérence
// avec le SIREN, que chaque appelant contrôle sur l'état final (lot FE-2d-2 : verifierIdentiteSociete, plus bas, et
// clients/metier.ts). Rend le numéro normalisé, ou null s'il est mal formé : chaque appelant refuse avec son message.
export function formatTvaIntracommunautaire(tva: string): string | null {
  const normalise = tva.replace(SEPARATEURS_IDENTIFIANT, '').toUpperCase();
  const format = /^([A-Z]{2})([0-9A-Z+*]{2,12})$/.exec(normalise);
  if (!format || !(PREFIXES_TVA_INTRACOMMUNAUTAIRE as readonly string[]).includes(format[1])) return null;
  if (format[1] === 'FR' && !/^FR[0-9A-Z]{2}\d{9}$/.test(normalise)) return null;
  return normalise;
}

// TVA intracommunautaire de la société, déjà lue comme texte (vide → null), au format ci-dessus.
export function normaliserTvaIntraSociete(tva: string | null): string | null {
  if (tva === null) return null;
  return formatTvaIntracommunautaire(tva) ?? refuser(REFUS_TVA_SOCIETE);
}

// Valeur d'une liste fermée : null ou vide vaut « non renseigné ».
function valeurDeListe(valeur: unknown, liste: readonly string[], refus: string): string | null {
  if (valeur === null) return null;
  if (typeof valeur !== 'string') return refuser(refus);
  const code = valeur.trim();
  if (!code) return null;
  return liste.includes(code) ? code : refuser(refus);
}

// Date d'obligation : date seule, saisie en JJ-MM-AAAA (ou relue telle que l'API la renvoie), enregistrée à minuit UTC
// comme toute date métier. null ou vide vaut « non renseignée ». Aucune date n'est déduite de la catégorie (règle fiscale).
export function lireDateObligation(valeur: unknown): string | null {
  if (valeur === null || valeur === '') return null;
  return dateIsoStricte(typeof valeur === 'string' ? valeur.trim() : valeur) ?? refuser(REFUS_DATE_OBLIGATION);
}

// Option pour les débits : trois états, non renseignée (null), oui (true), non (false) ; EX-15, « l'option est générale ».
export function lireOptionDebits(valeur: unknown): boolean | null {
  if (valeur === null || typeof valeur === 'boolean') return valeur;
  return refuser(REFUS_OPTION_DEBITS);
}

// Contrôle de la facture électronique avant le numéro (lot FE-2d-3b ; FE-2 Q1 A : réglage de la société désactivé par
// défaut, journalisé ; le connecteur FE-4 l'activera) : deux états, oui (true) ou non (false), sans « non renseigné » (la
// colonne est NOT NULL, false par défaut). Effet : factures/controleFactureElectronique.ts ; depuis le lot FE-3c-2, il soumet
// aussi le fichier CII de la pièce au validateur officiel (factures/validateurOfficiel.ts), qui doit répondre ; depuis le lot
// FE-3c-3, il refuse aussi un signe que le Factur-X imprimerait « ? » (factures/signesFacturX.ts).
export function lireControleFactureElectronique(valeur: unknown): boolean {
  return typeof valeur === 'boolean' ? valeur : refuser(REFUS_CONTROLE_FACTURE_ELECTRONIQUE);
}

// Code pays de la société : une valeur de la liste, telle quelle, sans normalisation (ni majuscules, ni retrait des espaces) ;
// toute autre valeur, `null` et le texte vide compris, est refusée : le code pays est obligatoire (NOT NULL en base).
export function lireCodePaysSociete(valeur: unknown): string {
  return typeof valeur === 'string' && libellePays(valeur) !== undefined ? valeur : refuser(REFUS_CODE_PAYS);
}

// Filet de la contrainte de la base (CompanySettings_codePays_check), si une écriture passait le contrôle de l'API : la route
// répond alors le message fixe de la saisie (REFUS_CODE_PAYS), jamais le texte de l'erreur ; toute autre erreur reste un 500
// sans détail (#414).
export function violeContrainteCodePaysSociete(message: string): boolean {
  return message.includes('CompanySettings_codePays_check');
}

// IBAN (ISO 13616) : 2 lettres de pays, 2 chiffres de clé, puis 11 à 30 caractères du numéro de compte (15 à 34 en tout ;
// longueur propre à chaque pays non contrôlée, choix par défaut 3 du cadrage FE-2d-2, à confirmer), et clé ISO 7064 MOD 97-10 :
// les 4 premiers caractères passent à la fin, chaque lettre devient son rang plus 9 (A = 10 … Z = 35), et le nombre obtenu,
// divisé par 97, laisse 1. Calcul par tranches, sans grand entier.
const FORMAT_IBAN = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;
export function ibanValide(iban: string): boolean {
  if (!FORMAT_IBAN.test(iban)) return false;
  const chiffres = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (lettre) => String(lettre.charCodeAt(0) - 55));
  let reste = 0;
  for (const chiffre of chiffres) reste = (reste * 10 + Number(chiffre)) % 97;
  return reste === 1;
}
// BIC (ISO 9362) : 4 caractères de l'établissement (lettres ou chiffres, ISO 9362:2014), 2 lettres du pays, 2 caractères de la
// localisation, puis 3 caractères facultatifs de l'agence (choix par défaut 3 du cadrage FE-2d-2, à confirmer).
const FORMAT_BIC = /^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

// IBAN et BIC : texte normalisé (espaces retirés, majuscules), puis contrôlé (lot FE-2d-2, réponse Q4 A, points 1 et 2) ; vide
// → null.
export function lireCoordonneeBancaire(valeur: unknown, champ: 'iban' | 'bic'): string | null {
  const texte = texteFacultatif(valeur, champ);
  const normalise = texte === null ? null : texte.replace(/\s/g, '').toUpperCase() || null;
  if (normalise === null) return null;
  if (champ === 'iban') return ibanValide(normalise) ? normalise : refuser(REFUS_IBAN_SOCIETE);
  return FORMAT_BIC.test(normalise) ? normalise : refuser(REFUS_BIC_SOCIETE);
}

// Champs nouveaux de la fiche, lus du corps de PUT /api/company : un champ absent n'est pas modifié. Les adresses de
// réception des statuts (BT-34) et des factures sont des identifiants d'adressage, et non des courriels : texte aux
// espaces de bord retirés, sans contrôle tant que l'annexe A de la norme XP Z12-012 n'a pas été relue.
export function identiteFiscalePayload(body: Record<string, unknown>): Record<string, string | boolean | null> {
  const data: Record<string, string | boolean | null> = {};
  if (body.siren !== undefined) data.siren = lireSirenSociete(body.siren);
  if (body.codePays !== undefined) data.codePays = lireCodePaysSociete(body.codePays);
  if (body.categorieEntreprise !== undefined) data.categorieEntreprise = valeurDeListe(body.categorieEntreprise, CATEGORIES_ENTREPRISE, REFUS_CATEGORIE_ENTREPRISE);
  if (body.dateObligation !== undefined) data.dateObligation = lireDateObligation(body.dateObligation);
  if (body.regimeTva !== undefined) data.regimeTva = valeurDeListe(body.regimeTva, REGIMES_TVA, REFUS_REGIME_TVA);
  if (body.optionDebits !== undefined) data.optionDebits = lireOptionDebits(body.optionDebits);
  if (body.controleFactureElectronique !== undefined) data.controleFactureElectronique = lireControleFactureElectronique(body.controleFactureElectronique);
  for (const champ of ['adresseReceptionStatuts', 'adresseReceptionFactures'] as const) {
    if (body[champ] !== undefined) data[champ] = texteFacultatif(body[champ], champ);
  }
  for (const champ of CHAMPS_COORDONNEES_BANCAIRES) {
    if (body[champ] !== undefined) data[champ] = lireCoordonneeBancaire(body[champ], champ);
  }
  if (body.moyenPaiementAttendu !== undefined) data.moyenPaiementAttendu = valeurDeListe(body.moyenPaiementAttendu, MOYENS_REGLEMENT, REFUS_MOYEN_PAIEMENT_ATTENDU);
  return data;
}

const renseigne = (valeur: unknown): valeur is string => typeof valeur === 'string' && valeur.trim() !== '';

// SIRET, TVA et SIREN sur l'état final, requête et ligne verrouillée réunies : appelé sous le verrou de PUT /api/company.
//   - SIRET et SIREN (lot FE-1a, BR-FR-09) : contrôlés quand la requête envoie le SIRET ou le SIREN ; changer le SIREN d'une
//     société qui porte le SIRET d'un autre SIREN est donc refusé ;
//   - TVA française et SIREN (lot FE-2d-2, réponse Q4 A, point 3) : contrôlés quand la requête envoie la TVA, le SIRET ou le
//     SIREN (cadrage FE-2d-2, § 2.3) ; une TVA qui commence par FR finit par les 9 chiffres du SIREN. Sans SIREN, la TVA n'est
//     pas rapprochée, comme le SIRET (choix
//     par défaut 4 du cadrage FE-2d-2, à confirmer).
// Une requête qui n'envoie aucune de ces données ne revalide pas la ligne, et une valeur vide en base ('' ou null) vaut absence :
// le singleton est aussi écrit directement par des tests.
export function verifierIdentiteSociete(
  data: Record<string, unknown>,
  avant: { siret?: string | null; siren?: string | null; tvaIntra?: string | null } | null | undefined,
): void {
  const final = (champ: 'siret' | 'siren' | 'tvaIntra') => (champ in data ? data[champ] : avant?.[champ]);
  const siren = final('siren');
  if (('siret' in data || 'siren' in data) && renseigne(final('siret')) && renseigne(siren)) {
    if ((final('siret') as string).trim().slice(0, 9) !== siren.trim()) refuser(REFUS_SIRET_SIREN_SOCIETE);
  }
  const tva = final('tvaIntra');
  if (('tvaIntra' in data || 'siret' in data || 'siren' in data) && renseigne(tva) && renseigne(siren) && tva.trim().startsWith('FR')) {
    if (tva.trim().slice(-9) !== siren.trim()) refuser(REFUS_TVA_SIREN_SOCIETE);
  }
}

// Identité de la société telle qu'un lecteur la reçoit : l'IBAN et le BIC ne sont rendus qu'à l'administration
// (TYPES_ADMINISTRATION, par GET /api/company), jamais à une clé company:read ; les autres champs, nouveaux compris, restent
// lisibles par tout compte connecté et par la clé, comme l'identité actuelle. Les clés retirées sont absentes de la réponse.
export function societeLisible<T extends object>(societe: T, avecCoordonneesBancaires: boolean): Partial<T> {
  if (avecCoordonneesBancaires) return societe;
  const copie: Record<string, unknown> = { ...(societe as Record<string, unknown>) };
  for (const champ of CHAMPS_COORDONNEES_BANCAIRES) delete copie[champ];
  return copie as Partial<T>;
}
