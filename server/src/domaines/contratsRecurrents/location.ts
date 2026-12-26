import { dateIsoStricte } from '../../commun/dates';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { finEngagement } from './echeancier';
import { SaisieContratRecurrentInvalide, lireDateSignature, lireLibelle, lireLocationMateriel, texteSansControle } from './metier';

// Location financée (lot K-6a ; réponses de Nelson du 25-12-2026 aux questions Q-K6-1 à Q-K6-5, issue #1049). Le financeur
// achète le matériel à l'entreprise, le loue au client et lui facture les loyers (Q-K6-1, « Le financeur »). Iris n'en tient
// que l'essentiel du contrat (Q-K6-2) : client, financeur, numéro de dossier, début, durée, date de fin, loyer et périodicité
// indicatifs. Pas d'échéancier calculé, pas de ligne de prix, pas de facture de loyer, ni reconduction, ni préavis, ni régime
// du client, ni remise, ni augmentation, ni résiliation notée, ni contrat de maintenance rattaché (choix par défaut 5 à 7 de
// l'issue #1049, à confirmer ; CHECK et déclencheurs de la migration 20261225200000_location_financee). Le matériel se facture
// au financeur par une facture hors affaire ordinaire (Q-K6-3), sans lien avec ce contrat. La location en propre (Q-K6-4,
// « Oui, comme un abonnement ») se saisit comme un abonnement : elle n'est pas de ce type.

export const TYPE_LOCATION = 'LOCATION';
export const estLocation = (contrat: { type: string }): boolean => contrat.type === TYPE_LOCATION;

// Refus de l'API, en clair (les gardes de la base disent la même chose).
export const REFUS_LIGNES_LOCATION = 'Une location financée n’a pas de lignes de prix : les loyers sont facturés par le financeur.';
export const REFUS_ECHEANCIER_LOCATION = 'Une location financée n’a pas d’échéancier dans Iris : les loyers sont facturés par le financeur.';
export const REFUS_FACTURE_LOCATION = 'Une location financée ne se facture pas depuis son contrat : les loyers sont facturés par le financeur. Le matériel se facture au financeur par une facture hors affaire.';
export const REFUS_RESILIATION_LOCATION = 'Une location financée ne se résilie pas dans Iris : sa fin se règle avec le financeur. Clôturez le contrat, avec un motif.';
export const REFUS_RATTACHEMENT_LOCATION = 'Une location financée n’a pas de contrat de maintenance rattaché.';
export const REFUS_HORS_LOCATION = 'Une location financée n’a ni reconduction tacite, ni préavis, ni régime du client, ni remise, ni augmentation : son contrat est celui du financeur.';
const REFUS_NUMERO_DOSSIER = 'Le numéro de dossier chez le financeur est obligatoire : 1 à 50 caractères, sans caractère de contrôle.';
const REFUS_LOYER = 'Le loyer indicatif doit être un montant HT strictement positif, au centime, ou vide.';
const REFUS_PERIODICITE = 'Choisissez la périodicité des loyers : mensuelle, trimestrielle, semestrielle ou annuelle.';
const REFUS_TERME = 'Choisissez le terme des loyers : à échoir ou échu.';
// Envoyé à la modification de tout contrat (la route ne lit pas encore son type) : vaut pour une location et pour les autres types.
export const REFUS_FINANCEUR_FIGE = 'Le financeur ne se modifie pas : celui d’une location financée est figé (annulez-la et créez-en une nouvelle), et les autres contrats n’en ont pas.';
export const REFUS_CHAMPS_LOCATION = 'Le financeur, le numéro de dossier, le loyer indicatif et le site de livraison ne concernent qu’une location financée.';
export const REFUS_LOYER_EXIGE = 'La périodicité des loyers change : indiquez aussi le loyer indicatif de la nouvelle période (vide s’il n’est pas connu).';
// Champs propres à une location financée : refusés, avec une valeur, à la création d'un autre type.
export const CHAMPS_PROPRES_LOCATION = ['financeurId', 'numeroDossier', 'loyerHt', 'siteLivraisonId'] as const;
export const REFUS_DOSSIER_EN_DOUBLE = 'Ce numéro de dossier est déjà celui d’une autre location de ce financeur (hors location annulée).';

// Options qu'une location n'a pas : refusées si elles sont envoyées avec une valeur (une reconduction « non », envoyée par un
// formulaire commun, est admise : c'est celle d'une location).
const CLES_HORS_LOCATION = ['reconductionTacite', 'dureeReconductionMois', 'preavisMois', 'regimeConsommateur', 'tauxRemise', 'tauxAugmentation'] as const;
export const champVide = (value: unknown): boolean => vide(value);
const vide = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
const aLaCle = (body: Record<string, unknown>, cle: string) => Object.prototype.hasOwnProperty.call(body, cle);

export function cleHorsLocationEnvoyee(body: Record<string, unknown>): boolean {
  return CLES_HORS_LOCATION.some((cle) => !vide(body[cle]) && !(cle === 'reconductionTacite' && body[cle] === false));
}

type Bornes = { engagementMinMois: number; engagementMaxMois: number };

function entier(value: unknown): number {
  if (typeof value === 'number') return Number.isInteger(value) ? value : NaN;
  if (typeof value === 'string' && /^\d{1,10}$/.test(value.trim())) return Number(value.trim());
  return NaN;
}

// Site de livraison (lot K-6d-1) : identifiant d'un site du client locataire, ou vide (aucun site). L'appartenance au client se
// vérifie dans la transaction (locationFactures.ts, exigerSiteDuLocataire).
const REFUS_SITE_LIVRAISON = 'Le site de livraison est un site du client locataire, choisi dans sa liste, ou vide.';
export function lireSiteLivraison(value: unknown): string | null {
  if (vide(value)) return null;
  if (typeof value !== 'string' || value.length > 100) throw new SaisieContratRecurrentInvalide(REFUS_SITE_LIVRAISON);
  return value.trim();
}

export function lireNumeroDossier(value: unknown): string {
  const numero = texteSansControle(value, 1, 50);
  if (!numero) throw new SaisieContratRecurrentInvalide(REFUS_NUMERO_DOSSIER);
  return numero;
}

// Loyer HT indicatif, par période de la périodicité du contrat : vide pour « non connu » ; sinon strictement positif, au
// centime, dix chiffres avant la virgule au plus (colonne DECIMAL(12,2)). Indicatif : Iris ne le facture pas et n'en tire
// aucun total.
export function lireLoyer(value: unknown): number | null {
  if (vide(value)) return null;
  const loyer = nombreDecimalNonNegatif(value, 10);
  if (loyer === null) throw new SaisieContratRecurrentInvalide(REFUS_LOYER);
  return loyer;
}

function lirePeriodicite(value: unknown): number {
  const periodicite = entier(value);
  if (![1, 3, 6, 12].includes(periodicite)) throw new SaisieContratRecurrentInvalide(REFUS_PERIODICITE);
  return periodicite;
}

function lireTerme(value: unknown): string {
  const terme = String(value ?? '');
  if (!['ECHU', 'A_ECHOIR'].includes(terme)) throw new SaisieContratRecurrentInvalide(REFUS_TERME);
  return terme;
}

// Durée de la location, en mois : obligatoire et bornée par les paramètres d'engagement de la société (choix par défaut 5 de
// l'issue #1049, à confirmer), comme la durée d'engagement d'un abonnement ; elle donne la date de fin affichée.
function lireDuree(value: unknown, bornes: Bornes): number {
  const duree = entier(value);
  if (!Number.isInteger(duree) || duree < bornes.engagementMinMois || duree > bornes.engagementMaxMois) {
    throw new SaisieContratRecurrentInvalide(`La durée de la location doit être un nombre entier de mois entre ${bornes.engagementMinMois} et ${bornes.engagementMaxMois}.`);
  }
  return duree;
}

// Saisie de la création d'une location : libellé, date de début, date de signature facultative, durée, périodicité et terme
// des loyers (indicatifs, obligatoires comme pour tout contrat), numéro de dossier, loyer facultatif. Le financeur et le client
// se lisent dans la route, sous la transaction. Aucune valeur par défaut (« pas de valeurs par defaut », réponse du 28-11-2026).
export function lireSaisieLocation(body: Record<string, unknown>, bornes: Bornes) {
  if (cleHorsLocationEnvoyee(body)) throw new SaisieContratRecurrentInvalide(REFUS_HORS_LOCATION);
  lireLocationMateriel(body.locationMateriel, TYPE_LOCATION); // Case de l'abonnement (lot K-6c) : refusée si cochée.
  if (Array.isArray(body.lignes) ? body.lignes.length > 0 : !vide(body.lignes)) throw new SaisieContratRecurrentInvalide(REFUS_LIGNES_LOCATION);
  const libelle = lireLibelle(body.libelle);
  const dateDebut = dateIsoStricte(body.dateDebut);
  if (!dateDebut) throw new SaisieContratRecurrentInvalide('La date de début doit être valide au format JJ-MM-AAAA.');
  const dateSignature = lireDateSignature(body.dateSignature);
  if (!aLaCle(body, 'dureeEngagementMois')) throw new SaisieContratRecurrentInvalide('Indiquez la durée de la location, en mois.');
  return {
    type: TYPE_LOCATION, libelle, dateDebut, dateSignature,
    periodiciteFacturationMois: lirePeriodicite(body.periodiciteFacturationMois),
    terme: lireTerme(body.terme),
    dureeEngagementMois: lireDuree(body.dureeEngagementMois, bornes),
    reconductionTacite: false,
    numeroDossier: lireNumeroDossier(body.numeroDossier),
    loyerHt: lireLoyer(body.loyerHt),
    siteLivraisonId: lireSiteLivraison(body.siteLivraisonId),
  };
}

// Modification d'une location, avec un motif : libellé, date de signature, numéro de dossier, loyer, périodicité, terme et
// durée. Le client, le type, la date de début et le financeur sont figés (refusés par la route) ; les options qu'une location
// n'a pas sont refusées. Seuls les champs envoyés changent.
export const CHAMPS_MODIFIABLES_LOCATION = ['libelle', 'dateSignature', 'numeroDossier', 'loyerHt', 'periodiciteFacturationMois', 'terme', 'dureeEngagementMois', 'siteLivraisonId'] as const;
export type ModificationLocation = {
  libelle?: string; dateSignature?: string | null; numeroDossier?: string; loyerHt?: number | null;
  periodiciteFacturationMois?: number; terme?: string; dureeEngagementMois?: number; siteLivraisonId?: string | null;
};
export function lireModificationLocation(body: Record<string, unknown>, bornes: Bornes): ModificationLocation {
  if (cleHorsLocationEnvoyee(body)) throw new SaisieContratRecurrentInvalide(REFUS_HORS_LOCATION);
  lireLocationMateriel(body.locationMateriel, TYPE_LOCATION); // Case de l'abonnement (lot K-6c) : refusée si cochée.
  const donnees: ModificationLocation = {};
  if (aLaCle(body, 'libelle')) donnees.libelle = lireLibelle(body.libelle);
  if (aLaCle(body, 'dateSignature')) donnees.dateSignature = lireDateSignature(body.dateSignature);
  if (aLaCle(body, 'numeroDossier')) donnees.numeroDossier = lireNumeroDossier(body.numeroDossier);
  if (aLaCle(body, 'loyerHt')) donnees.loyerHt = lireLoyer(body.loyerHt);
  if (aLaCle(body, 'periodiciteFacturationMois')) donnees.periodiciteFacturationMois = lirePeriodicite(body.periodiciteFacturationMois);
  if (aLaCle(body, 'terme')) donnees.terme = lireTerme(body.terme);
  if (aLaCle(body, 'dureeEngagementMois')) donnees.dureeEngagementMois = lireDuree(body.dureeEngagementMois, bornes);
  if (aLaCle(body, 'siteLivraisonId')) donnees.siteLivraisonId = lireSiteLivraison(body.siteLivraisonId);
  return donnees;
}

// Vrai si la modification ne change rien (dates comparées en ISO, loyer en nombre).
export function modificationLocationSansEffet(
  donnees: ModificationLocation,
  contrat: { libelle: string; dateSignature: Date | null; numeroDossier: string | null; loyerHt: unknown; periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null; siteLivraisonId: string | null },
): boolean {
  const loyerEnPlace = contrat.loyerHt === null || contrat.loyerHt === undefined ? null : Number(String(contrat.loyerHt));
  return (donnees.libelle === undefined || donnees.libelle === contrat.libelle)
    && (donnees.dateSignature === undefined || donnees.dateSignature === (contrat.dateSignature?.toISOString() ?? null))
    && (donnees.numeroDossier === undefined || donnees.numeroDossier === contrat.numeroDossier)
    && (donnees.loyerHt === undefined || donnees.loyerHt === loyerEnPlace)
    && (donnees.periodiciteFacturationMois === undefined || donnees.periodiciteFacturationMois === contrat.periodiciteFacturationMois)
    && (donnees.terme === undefined || donnees.terme === contrat.terme)
    && (donnees.dureeEngagementMois === undefined || donnees.dureeEngagementMois === contrat.dureeEngagementMois)
    && (donnees.siteLivraisonId === undefined || donnees.siteLivraisonId === contrat.siteLivraisonId);
}

// Date de fin d'une location : dernier jour de sa durée (veille de l'anniversaire), comme la fin d'un engagement. Rendue par la
// fiche ; null pour un autre type.
export function dateFinLocation(contrat: { type: string; dateDebut: Date | string; dureeEngagementMois: number | null }): string | null {
  return estLocation(contrat) ? finEngagement(contrat.dateDebut, contrat.dureeEngagementMois) : null;
}

// Doublon du numéro de dossier chez un même financeur (index unique partiel de la migration), reconnu à son nom.
export function estDoublonDossier(error: unknown): boolean {
  const e = error as { code?: string; meta?: { target?: unknown } } | null;
  if (!e || e.code !== 'P2002') return false;
  const cible = e.meta?.target;
  const texte = Array.isArray(cible) ? cible.join(',') : String(cible ?? '');
  return texte.includes('numeroDossier');
}
