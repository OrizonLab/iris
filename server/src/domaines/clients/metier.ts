import { formatTvaIntracommunautaire } from '../administration/identiteFiscale';
import { CODE_PAYS_PAR_DEFAUT, REFUS_CODE_PAYS, libellePays } from './pays';

const EMAIL_SIMPLE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function optionalClientText(value: unknown, field: string, max = 500): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) throw new Error(`Champ client invalide : ${field}`);
  return value.trim() || null;
}
function optionalClientEmail(value: unknown): string | null {
  const email = optionalClientText(value, 'email', 254);
  if (email && !EMAIL_SIMPLE.test(email)) throw new Error('Champ client invalide : email');
  return email?.toLowerCase() || null;
}
function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new Error(`Champ client invalide : ${field}`);
  return value;
}
// Refus de saisie d'un client, d'un contact ou d'un site, rendu en 400 avec son message (clients/routes.ts).
export class ClientSaisieError extends Error {}
const refuser = (message: string): never => { throw new ClientSaisieError(message); };

// ---------------------------------------------------------------------------
// Identité fiscale d'un client (lot FE-1c, fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md : « type de client, SIRET
// facultatif, TVA contrôlée, code pays ISO 3166-1 des sites, adresse électronique de facturation (BT-49) »). Depuis le lot
// FE-2d-2 (réponse Q4 A de Nelson du 13-12-2026, points 3 et 4), une TVA française porte le SIREN du client (ses 9 derniers
// chiffres) et un particulier n'a pas de TVA. La base garde les règles de FE-1c (contraintes Client_typeClient_check,
// Client_typeClient_siren_check, Client_siret_check, Client_adresseFacturationElectronique_check, ClientSite_codePays_check) ;
// l'adresse électronique de facturation écrite avec le SIREN et les deux règles de la TVA sont contrôlées par l'API seule
// (choix par défaut 5 du cadrage FE-2d-2, à confirmer : aucune migration).
// ---------------------------------------------------------------------------

// Six types de client (N-09, confirmée par Nelson le 28-11-2026). Un client créé sans type est « B2B France » (fiche,
// « type de client : B2B France pour un client avec SIREN » ; choix par défaut 15 du cadrage, à confirmer).
export const TYPES_CLIENT = ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION'] as const;
export type TypeClient = typeof TYPES_CLIENT[number];
export const TYPE_CLIENT_PAR_DEFAUT: TypeClient = 'B2B_FRANCE';
export const TYPE_CLIENT_PARTICULIER: TypeClient = 'PARTICULIER';
// Libellés français des types, ceux de l'écran (client/src/lib/identiteClient.ts, comparés par un test) : refus du type et
// signal du type de client et du pays (factures/enTete.ts).
export const LIBELLES_TYPE_CLIENT: Record<TypeClient, string> = {
  B2B_FRANCE: 'B2B France', B2B_UE: 'B2B UE', B2B_HORS_UE: 'B2B hors UE', PARTICULIER: 'Particulier', ENTITE_PUBLIQUE: 'Entité publique', ASSOCIATION: 'Association',
};
// Types dont le SIREN est exigé pour signer un devis et pour émettre une facture (lot FE-2d-2 ; réponse « A » de Nelson du
// 13-12-2026 à la question Q1 de FE-1, dont l'option A, texte de Claude Code du 05-12-2026, est « SIREN exigé pour « B2B
// France » et « Entité publique » ; interdit pour « Particulier » ; facultatif pour « B2B UE », « B2B hors UE » et
// « Association » » ; lecture retenue, à corriger par Nelson si besoin : à la signature d'un devis comme à l'émission d'une
// facture ; elle remplace la règle du 23-10-2026). Règle en code, sans réglage : identification du client sur la facture, décidée
// par Nelson (règle permanente 1 ; docs/PARAMETRAGE-INVENTAIRE.md). documents/identiteClient.ts l'applique ; copie de l'écran
// dans client/src/lib/identiteClient.ts, comparée par un test.
export const TYPES_CLIENT_SIREN_EXIGE: readonly TypeClient[] = ['B2B_FRANCE', 'ENTITE_PUBLIQUE'];
export const sirenExige = (typeClient: unknown): boolean => (TYPES_CLIENT_SIREN_EXIGE as readonly unknown[]).includes(typeClient);

// La case « pas de SIRET » est retirée (choix par défaut 11 du cadrage, à confirmer) : un champ inconnu étant ignoré, un
// `sansSiret: true` créerait sinon, sans le dire, un client « B2B France ». Il est refusé, en session comme par clé.
export const REFUS_SANS_SIRET = 'Le champ sansSiret n’existe plus : choisissez le type de client (typeClient).';
// Le refus nomme les types par les libellés de LIBELLES_TYPE_CLIENT, dans l'ordre de TYPES_CLIENT (comparés par les tests).
export const REFUS_TYPE_CLIENT = 'Type de client inconnu : choisissez B2B France, B2B UE, B2B hors UE, Particulier, Entité publique ou Association.';
export const REFUS_PARTICULIER_SIREN = 'Un client particulier n’a pas de SIREN : videz le SIREN ou choisissez un autre type de client.';
export const REFUS_PARTICULIER_TVA = 'Un client particulier n’a pas de numéro de TVA intracommunautaire : videz la TVA ou choisissez un autre type de client.';
export const REFUS_TVA_SANS_SIREN = 'Une TVA française suppose le SIREN du client : renseignez d’abord le SIREN, ou videz la TVA.';
export const REFUS_TVA_AUTRE_SIREN = 'La TVA française du client doit finir par son SIREN (FR, une clé de 2 caractères, puis les 9 chiffres du SIREN) : corrigez la TVA ou le SIREN.';
export const REFUS_SIRET_CLIENT = 'Le SIRET du client doit contenir 14 chiffres.';
export const REFUS_SIRET_SANS_SIREN = 'Un SIRET suppose le SIREN du client : renseignez d’abord le SIREN, ou videz le SIRET.';
export const REFUS_SIRET_AUTRE_SIREN = 'Le SIRET du client doit commencer par son SIREN (ses 9 premiers chiffres) : corrigez le SIRET ou le SIREN.';
export const REFUS_TVA_CLIENT = 'Le numéro de TVA intracommunautaire du client est mal formé : code d’un État membre de l’Union européenne (FR, BE, DE…) suivi de 2 à 12 chiffres ou lettres ; pour la France, FR, une clé de 2 caractères puis 9 chiffres.';
export const REFUS_ADRESSE_FACTURATION = 'L’adresse électronique de facturation du client est mal formée : 125 caractères au plus, lettres sans accent, chiffres, points, tirets et tirets bas.';
export const REFUS_ADRESSE_FACTURATION_SANS_SIREN = 'Une adresse électronique de facturation suppose le SIREN du client : renseignez d’abord le SIREN, ou videz l’adresse.';
export const REFUS_ADRESSE_FACTURATION_SIREN = 'L’adresse électronique de facturation du client s’écrit avec son SIREN : le SIREN seul, ou le SIREN suivi d’un tiret bas et d’un complément (SIREN_…).';
// Code pays d'un site hors liste : message commun à la société, défini dans ./pays.
export { REFUS_CODE_PAYS };
// Lot FE-2a-1 (réponse Q13 A de Nelson du 06-12-2026) : la colonne `pays` d'un site est retirée, le code pays est la seule
// source. Un corps qui porte encore la clé `pays`, quelle que soit sa valeur, est refusé, en session comme par clé (choix par
// défaut, à confirmer) : ignoré en silence, un libellé envoyé laisserait croire qu'il a été enregistré.
export const REFUS_PAYS_SITE = 'Le champ pays n’existe plus : le pays d’un site se choisit par son code (codePays).';

// Données d'identité fiscale de la fiche : un changement de l'une d'elles s'écrit au journal des clients et est refusé à une
// clé d'intégration (./journal). Toutes se contrôlent ensemble sur l'état final de la fiche (la TVA depuis le lot FE-2d-2).
export const CHAMPS_IDENTITE_FISCALE_CLIENT = ['typeClient', 'siren', 'siret', 'tvaIntra', 'adresseFacturationElectronique'] as const;
const CHAMPS_ETAT_FINAL = CHAMPS_IDENTITE_FISCALE_CLIENT;
export type IdentiteFiscaleClient = {
  typeClient: string; siren: string | null; siret: string | null; tvaIntra: string | null; adresseFacturationElectronique: string | null;
};

// Séparateurs tolérés dans la saisie d'un identifiant (« 123 456 789 », « 123.456.789 », « 123-456-789 ») : retirés avant le
// contrôle, l'identifiant est enregistré en chiffres seuls.
const SEPARATEURS_IDENTIFIANT = /[\s.-]/g;
// Adresse électronique de facturation (BT-49, EX-14) : caractères `A-Z a-z 0-9 - _ .` (BR-FR-23), 125 au plus (BR-FR-25).
const ADRESSE_FACTURATION = /^[A-Za-z0-9._-]+$/;
const LONGUEUR_MAX_ADRESSE_FACTURATION = 125;

function lireTypeClient(valeur: unknown): TypeClient | undefined {
  if (valeur === undefined) return undefined;
  const code = typeof valeur === 'string' ? valeur.trim() : '';
  return (TYPES_CLIENT as readonly string[]).includes(code) ? code as TypeClient : refuser(REFUS_TYPE_CLIENT);
}

// SIRET : facultatif (fiche), 14 chiffres après retrait des séparateurs (BR-FR-09) ; vide → null.
function lireSiretClient(valeur: unknown): string | null {
  const texte = optionalClientText(valeur, 'siret');
  if (texte === null) return null;
  const siret = texte.replace(SEPARATEURS_IDENTIFIANT, '');
  return /^\d{14}$/.test(siret) ? siret : refuser(REFUS_SIRET_CLIENT);
}

// TVA intracommunautaire : même contrôle de format que celle de la société (FE-1a), message propre au client ; vide → null.
function lireTvaClient(valeur: unknown): string | null {
  const texte = optionalClientText(valeur, 'tvaIntra');
  if (texte === null) return null;
  return formatTvaIntracommunautaire(texte) ?? refuser(REFUS_TVA_CLIENT);
}

// Adresse électronique de facturation : espaces de bord retirés, sans changement de casse ; vide → null. C'est un
// identifiant d'adressage (schéma 0225), et non un courriel.
function lireAdresseFacturation(valeur: unknown): string | null {
  const texte = optionalClientText(valeur, 'adresseFacturationElectronique', 2000);
  if (texte === null) return null;
  return texte.length <= LONGUEUR_MAX_ADRESSE_FACTURATION && ADRESSE_FACTURATION.test(texte) ? texte : refuser(REFUS_ADRESSE_FACTURATION);
}

// Contrôle de l'état final de la fiche, requête et fiche réunies (à la création, la requête seule), dans cet ordre (N8 du
// contrôle du cadrage FE-2d-2) :
//   - un particulier n'a pas de SIREN (règle du 23-10-2026, portée par le type), ni de TVA (Q4 A, point 4) ;
//   - un SIRET suppose le SIREN et commence par lui (BR-FR-09 ; choix par défaut 7 du cadrage, à confirmer) ;
//   - une TVA française (préfixe FR) suppose le SIREN, comme le SIRET (choix par défaut 4 du cadrage FE-2d-2, à confirmer), et
//     ses 9 derniers chiffres sont le SIREN (Q4 A, point 3) ; sa clé de 2 caractères n'est pas recalculée ; une TVA d'un autre
//     État membre n'est pas rapprochée ;
//   - l'adresse électronique de facturation suppose le SIREN et s'écrit `SIREN` ou `SIREN_…` (BR-FR-21, EX-14).
export function verifierIdentiteFiscaleClient(etat: IdentiteFiscaleClient): void {
  const { typeClient, siren, siret, tvaIntra, adresseFacturationElectronique: adresse } = etat;
  if (typeClient === TYPE_CLIENT_PARTICULIER && siren) refuser(REFUS_PARTICULIER_SIREN);
  if (typeClient === TYPE_CLIENT_PARTICULIER && tvaIntra) refuser(REFUS_PARTICULIER_TVA);
  if (siret) {
    if (!siren) refuser(REFUS_SIRET_SANS_SIREN);
    else if (siret.slice(0, 9) !== siren) refuser(REFUS_SIRET_AUTRE_SIREN);
  }
  if (tvaIntra?.startsWith('FR')) {
    if (!siren) refuser(REFUS_TVA_SANS_SIREN);
    else if (tvaIntra.slice(-9) !== siren) refuser(REFUS_TVA_AUTRE_SIREN);
  }
  if (adresse) {
    if (!siren) refuser(REFUS_ADRESSE_FACTURATION_SANS_SIREN);
    else if (adresse !== siren && !(adresse.startsWith(`${siren}_`) && adresse.length > siren.length + 1)) refuser(REFUS_ADRESSE_FACTURATION_SIREN);
  }
}

// Une modification touche-t-elle l'une des données contrôlées ensemble sur l'état final ?
export const toucheEtatFinalIdentite = (data: Record<string, unknown>) => CHAMPS_ETAT_FINAL.some((champ) => champ in data);

// État final d'une fiche modifiée : la valeur envoyée, sinon celle de la fiche verrouillée.
export function etatFinalIdentite(data: Record<string, unknown>, fiche: IdentiteFiscaleClient): IdentiteFiscaleClient {
  const final: Record<string, unknown> = { ...fiche };
  for (const champ of CHAMPS_IDENTITE_FISCALE_CLIENT) {
    if (champ in data) final[champ] = data[champ];
  }
  return final as IdentiteFiscaleClient;
}

// Changement d'identité fiscale : les seules données envoyées dont la valeur, après normalisation, diffère de celle de la
// fiche, avec leur valeur avant et après. null quand rien ne change : un renvoi des mêmes valeurs n'écrit rien au journal,
// et une clé d'intégration peut le faire.
export function changementIdentiteFiscale(data: Record<string, unknown>, fiche: IdentiteFiscaleClient): { avant: Record<string, string | null>; apres: Record<string, string | null> } | null {
  const avant: Record<string, string | null> = {};
  const apres: Record<string, string | null> = {};
  for (const champ of CHAMPS_IDENTITE_FISCALE_CLIENT) {
    if (!(champ in data) || data[champ] === fiche[champ]) continue;
    avant[champ] = fiche[champ] ?? null;
    apres[champ] = (data[champ] as string | null) ?? null;
  }
  return Object.keys(apres).length ? { avant, apres } : null;
}

// Filet des contraintes de la base, si une écriture passait le contrôle de l'API : le refus garde un message clair. Rend
// null pour une erreur qui n'est pas celle d'une de ces contraintes.
const CONTRAINTES_CLIENT: ReadonlyArray<readonly [string, string]> = [
  ['Client_typeClient_siren_check', REFUS_PARTICULIER_SIREN],
  ['Client_typeClient_check', REFUS_TYPE_CLIENT],
  ['Client_siret_check', REFUS_SIRET_AUTRE_SIREN],
  ['Client_adresseFacturationElectronique_check', REFUS_ADRESSE_FACTURATION],
  ['ClientSite_codePays_check', REFUS_CODE_PAYS],
];
export function messageContrainteClient(message: string): string | null {
  return CONTRAINTES_CLIENT.find(([contrainte]) => message.includes(contrainte))?.[1] ?? null;
}

export function clientPayload(body: Record<string, unknown>, creation = false) {
  if (Object.prototype.hasOwnProperty.call(body, 'sansSiret')) refuser(REFUS_SANS_SIRET);
  const typeClient = lireTypeClient(body.typeClient);
  const raisonSociale = optionalClientText(body.raisonSociale, 'raisonSociale');
  // Pour un particulier, le nom complet tient lieu de raison sociale.
  if (creation && !raisonSociale) throw new Error(typeClient === TYPE_CLIENT_PARTICULIER ? 'Le nom complet est obligatoire.' : 'La raison sociale est obligatoire.');
  // Le SIREN est saisi (et lu sur un Kbis) par groupes de trois : « 123 456 789 ». On le
  // normalise avant de le valider, sinon la mise en forme habituelle serait refusée.
  const sirenSaisi = optionalClientText(body.siren, 'siren', 20);
  const siren = sirenSaisi ? sirenSaisi.replace(SEPARATEURS_IDENTIFIANT, '') : null;
  if (siren && !/^\d{9}$/.test(siren)) throw new Error('Le SIREN doit contenir 9 chiffres.');
  const data: Record<string, unknown> = {};
  if (raisonSociale !== null) data.raisonSociale = raisonSociale;
  for (const field of ['nomCommercial', 'telephone'] as const) {
    if (body[field] !== undefined) data[field] = optionalClientText(body[field], field);
  }
  if (typeClient !== undefined) data.typeClient = typeClient;
  if (body.siren !== undefined) data.siren = siren;
  if (body.siret !== undefined) data.siret = lireSiretClient(body.siret);
  if (body.tvaIntra !== undefined) data.tvaIntra = lireTvaClient(body.tvaIntra);
  if (body.adresseFacturationElectronique !== undefined) data.adresseFacturationElectronique = lireAdresseFacturation(body.adresseFacturationElectronique);
  if (body.email !== undefined) data.email = optionalClientEmail(body.email);
  const actif = optionalBoolean(body.actif, 'actif');
  if (actif !== undefined) data.actif = actif;
  // À la création, la fiche n'a pas d'autre état que la requête ; à la modification, l'appelant
  // vérifie l'état final, requête et fiche réunies, sous le verrou de la fiche.
  if (creation) verifierIdentiteFiscaleClient(etatFinalIdentite(data, { typeClient: TYPE_CLIENT_PAR_DEFAUT, siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null }));
  return data;
}
export function contactPayload(body: Record<string, unknown>, creation = false) {
  const nom = optionalClientText(body.nom, 'nom');
  if (creation && !nom) throw new Error('Le nom du contact est obligatoire.');
  const data: Record<string, unknown> = {};
  if (nom) data.nom = nom;
  for (const field of ['prenom', 'fonction', 'telephone'] as const) {
    if (body[field] !== undefined) data[field] = optionalClientText(body[field], field);
  }
  if (body.email !== undefined) data.email = optionalClientEmail(body.email);
  for (const field of ['principal', 'estDecisionnaire', 'estSignataire'] as const) {
    const value = optionalBoolean(body[field], field);
    if (value !== undefined) data[field] = value;
  }
  return data;
}

// Pays d'un site (choix par défaut 12 du cadrage FE-1c, à confirmer) : il se choisit par son code ISO 3166-1 alpha-2, dans la
// liste de ./pays, sans normalisation ; le code est la seule source du pays depuis le lot FE-2a-1, qui a retiré le libellé
// enregistré (l'adresse imprimée le tire du code, factures/metier.ts). Un site créé sans code est en France.
function paysDuSite(body: Record<string, unknown>, creation: boolean): { codePays?: string } {
  if (body.codePays === undefined) return creation ? { codePays: CODE_PAYS_PAR_DEFAUT } : {};
  const codePays = typeof body.codePays === 'string' ? body.codePays : '';
  if (libellePays(codePays) === undefined) refuser(REFUS_CODE_PAYS);
  return { codePays };
}

export function sitePayload(body: Record<string, unknown>, creation = false) {
  // Clé `pays` refusée avant tout autre contrôle, celui du code compris (test par hasOwnProperty, comme `sansSiret`).
  if (Object.prototype.hasOwnProperty.call(body, 'pays')) refuser(REFUS_PAYS_SITE);
  const required = ['nom', 'adresse', 'codePostal', 'ville'] as const;
  const data: Record<string, unknown> = {};
  for (const field of [...required, 'complementAdresse'] as const) {
    const value = optionalClientText(body[field], field);
    if (creation && required.includes(field as any) && !value) throw new Error(`Le champ ${field} est obligatoire.`);
    if (value !== null) data[field] = value;
  }
  Object.assign(data, paysDuSite(body, creation));
  for (const field of ['estSiegeSocial', 'estSiteFacturation', 'estSiteIntervention', 'principal'] as const) {
    const value = optionalBoolean(body[field], field);
    if (value !== undefined) data[field] = value;
  }
  return data;
}
