import { Prisma } from '@prisma/client';
import type { AuthRequest } from '../../http/auth';
import { valeurJournal } from '../../commun/journal-administration';
import { FUSEAU_HORAIRE_PAR_DEFAUT, aujourdHuiEntreprise, dateIsoStricte } from '../../commun/dates';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { auteurJournalSav } from '../interventions/metier';
import { type RemisesSociete, contratRemisable, tauxRemiseSociete } from './remise';
import { REFUS_TAUX_AUGMENTATION, REFUS_TAUX_AUGMENTATION_MAINTENANCE, lireTauxAugmentation } from './augmentation';
import { REFUS_LOCATION_MATERIEL_TYPE, REFUS_LOCATION_MATERIEL_VALEUR } from './locationMateriel';

// Registre des contrats récurrents (lot (k), sous-lot K-1a-1 ; option A, réponses de Nelson du 28-11-2026) :
// lecture et contrôle des saisies, journal et verrou. Lignes de prix depuis le sous-lot K-1a-2 (jointure de la
// fiche ici ; saisie, ajout et clôture dans lignes.ts). Échéancier prévisionnel depuis K-1a-4 (echeancier.ts), sans facture.
// Remise pour paiement d'avance d'un abonnement remisable depuis le correctif des montants du 05-12-2026 (remise.ts).

// Listes de valeurs. La location financée (type LOCATION, lot K-6a) se lit à part (location.ts), sans ces options. Périodicités : réponse de Nelson du 28-11-2026
// (« une facture annuelle, trimestrielle, semestrielle ou mensuel »), en mois. Terme : échu ou à échoir,
// choisi pour chaque contrat (décision A4 ; réponse du 28-11-2026 à la question 4). Constantes, avec ces
// raisons : ce sont les valeurs décidées par Nelson, et la base les vérifie (CHECK) ; choix par défaut, à
// confirmer, plutôt qu'un paramètre « périodicités proposées » (règle permanente 1).
export const TYPES_CONTRAT_RECURRENT = ['ABONNEMENT', 'MAINTENANCE'] as const;
export const PERIODICITES_FACTURATION_MOIS = [1, 3, 6, 12] as const;
export const TERMES_CONTRAT_RECURRENT = ['ECHU', 'A_ECHOIR'] as const;

export const CONTRAT_RECURRENT_INCLUDE = {
  client: { select: { id: true, raisonSociale: true } },
  // Financeur d'une location financée (lot K-6a), avec la raison sociale de sa fiche client ; null pour un autre type.
  financeur: { select: { id: true, actif: true, client: { select: { id: true, raisonSociale: true } } } },
  // Site de livraison d'une location financée (lot K-6d-1), adresse lisible ; null pour un autre type ou sans site.
  siteLivraison: { select: { id: true, nom: true, adresse: true, complementAdresse: true, codePostal: true, ville: true, codePays: true } },
  contratMaintenance: { select: { id: true, titre: true, statut: true } },
  // Commercial du contrat (sous-lot I-4a), nom lisible ; null sans commercial (toujours pour un contrat de maintenance).
  commercial: { select: { id: true, name: true } },
} as const;

// Fiche d'un contrat, avec ses lignes de prix (lot K-1a-2), dans l'ordre. La liste et les entrées du journal du
// contrat (modification, clôture, annulation) gardent CONTRAT_RECURRENT_INCLUDE : elles ne recopient pas les prix.
export const CONTRAT_RECURRENT_FICHE_INCLUDE = {
  ...CONTRAT_RECURRENT_INCLUDE,
  lignes: { orderBy: { ordre: 'asc' } },
} as const;

export class SaisieContratRecurrentInvalide extends Error {}

const aLaCle = (body: Record<string, unknown>, cle: string) => Object.prototype.hasOwnProperty.call(body, cle);

// Texte libre d'une ligne : sans caractère de contrôle ni de mise en forme invisible, comme un motif.
export function texteSansControle(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null;
  const texte = value.trim();
  const longueur = [...texte].length;
  return longueur >= min && longueur <= max && !/[\p{Cc}\p{Cf}]/u.test(texte) ? texte : null;
}

// Nombre entier envoyé en nombre ou en chiffres seuls (« 12 ») ; tout le reste vaut NaN.
function entier(value: unknown): number {
  if (typeof value === 'number') return Number.isInteger(value) ? value : NaN;
  if (typeof value === 'string' && /^\d{1,10}$/.test(value.trim())) return Number(value.trim());
  return NaN;
}

const REFUS_LIBELLE = 'Le libellé du contrat doit contenir entre 3 et 200 caractères, sans caractère de contrôle.';
const REFUS_DATE_SIGNATURE = 'La date de signature doit être valide au format JJ-MM-AAAA, ou vide.';

export function lireLibelle(value: unknown): string {
  const libelle = texteSansControle(value, 3, 200);
  if (!libelle) throw new SaisieContratRecurrentInvalide(REFUS_LIBELLE);
  return libelle;
}

export function lireDateSignature(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const date = dateIsoStricte(value);
  if (!date) throw new SaisieContratRecurrentInvalide(REFUS_DATE_SIGNATURE);
  return date;
}

type Bornes = { engagementMinMois: number; engagementMaxMois: number };
const REFUS_TAUX_REMISE = 'La remise pour paiement d’avance doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus, ou vide pour aucune remise.';
export const REFUS_REMISE_NON_REMISABLE = 'La remise pour paiement d’avance ne s’applique qu’à un abonnement à échoir facturé par trimestre, semestre ou année.';
export const REFUS_REMISE_EXIGEE = 'La périodicité ou le terme change : indiquez la remise pour paiement d’avance du contrat (vide pour aucune remise).';
const REFUS_PERIODICITE = 'Choisissez la périodicité de facturation : mensuelle, trimestrielle, semestrielle ou annuelle.';
const REFUS_TERME = 'Choisissez le terme de facturation : à échoir ou échu.';
const REFUS_RECONDUCTION_EXIGEE = 'Avec un engagement, choisissez la reconduction tacite : oui ou non.';
const REFUS_RECONDUCTION_SANS_ENGAGEMENT = 'Un contrat sans engagement court jusqu’à sa résiliation : il n’a pas de reconduction tacite.';
// Options du cycle de vie (lot K-3a-1 ; réponses de Nelson du 22-12-2026, issue #995).
const REFUS_PREAVIS_EXIGE = 'Indiquez le préavis de résiliation, en mois entiers (0 pour aucun préavis).';
const REFUS_DUREE_RECONDUCTION_EXIGEE = 'Avec une reconduction tacite, indiquez la durée de chaque reconduction, en mois.';
const REFUS_DUREE_RECONDUCTION_SANS_RECONDUCTION = 'Sans reconduction tacite, le contrat n’a pas de durée de reconduction.';
export const REFUS_REGIME_EXIGE = 'Indiquez si le client relève du droit de la consommation (consommateur ou non-professionnel) : oui ou non.';
export const REFUS_REGIME_PARTICULIER = 'Un client particulier relève toujours du droit de la consommation.';

function lirePeriodicite(value: unknown): number {
  const periodicite = entier(value);
  if (!(PERIODICITES_FACTURATION_MOIS as readonly number[]).includes(periodicite)) throw new SaisieContratRecurrentInvalide(REFUS_PERIODICITE);
  return periodicite;
}
function lireTerme(value: unknown): string {
  const terme = String(value ?? '');
  if (!(TERMES_CONTRAT_RECURRENT as readonly string[]).includes(terme)) throw new SaisieContratRecurrentInvalide(REFUS_TERME);
  return terme;
}
// Durée d'engagement : null pour « sans engagement », sinon un entier entre les bornes de la société.
function lireDureeEngagement(value: unknown, bornes: Bornes): number | null {
  if (value === null) return null;
  const duree = entier(value);
  if (!Number.isInteger(duree) || duree < bornes.engagementMinMois || duree > bornes.engagementMaxMois) {
    throw new SaisieContratRecurrentInvalide(`La durée d’engagement doit être un nombre entier de mois entre ${bornes.engagementMinMois} et ${bornes.engagementMaxMois}, ou aucune pour un contrat sans engagement.`);
  }
  return duree;
}

// Préavis de résiliation (réponse de Nelson du 22-12-2026, « Saisi sur chaque contrat ») : un seul pour les deux parties
// (avis de l'expert-comptable, R-K3-5), en mois entiers, de 0 (aucun préavis) à la durée d'engagement la plus longue des
// paramètres (borne haute : choix par défaut, à confirmer, sans nouveau paramètre). Aucune valeur proposée.
function lirePreavis(value: unknown, bornes: Bornes): number {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) throw new SaisieContratRecurrentInvalide(REFUS_PREAVIS_EXIGE);
  const preavis = entier(value);
  if (!Number.isInteger(preavis) || preavis < 0 || preavis > bornes.engagementMaxMois) {
    throw new SaisieContratRecurrentInvalide(`Le préavis de résiliation doit être un nombre entier de mois entre 0 (aucun préavis) et ${bornes.engagementMaxMois}.`);
  }
  return preavis;
}

// Durée de chaque reconduction tacite (réponse de Nelson du 22-12-2026, « De 12 à 60 mois » ; conséquence affichée : « Mêmes
// bornes que l'engagement, sans durée indéterminée ») : un entier entre les bornes de l'engagement des paramètres. Aucune
// valeur proposée (NK-04, « pas de valeurs par defaut »).
function lireDureeReconduction(value: unknown, bornes: Bornes): number {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) throw new SaisieContratRecurrentInvalide(REFUS_DUREE_RECONDUCTION_EXIGEE);
  const duree = entier(value);
  if (!Number.isInteger(duree) || duree < bornes.engagementMinMois || duree > bornes.engagementMaxMois) {
    throw new SaisieContratRecurrentInvalide(`La durée de chaque reconduction doit être un nombre entier de mois entre ${bornes.engagementMinMois} et ${bornes.engagementMaxMois}.`);
  }
  return duree;
}

// Régime du client (réponse de Nelson du 22-12-2026, « Oui, association proposée » ; avis de l'expert-comptable, R-K3-1) :
// vrai si le client relève du droit de la consommation, comme consommateur ou non-professionnel. Imposé pour un particulier
// (faux refusé) ; sans la clé, vrai pour un particulier ou une association (valeur proposée, comme le formulaire) ; pour
// toute autre personne morale, au choix : la clé est exigée. Seule une modification qui l'envoie le relit.
export function lireRegimeConsommateur(body: Record<string, unknown>, typeClient: string): boolean {
  if (!aLaCle(body, 'regimeConsommateur')) {
    if (typeClient === 'PARTICULIER' || typeClient === 'ASSOCIATION') return true;
    throw new SaisieContratRecurrentInvalide(REFUS_REGIME_EXIGE);
  }
  const regime = body.regimeConsommateur;
  if (typeof regime !== 'boolean') throw new SaisieContratRecurrentInvalide(REFUS_REGIME_EXIGE);
  if (!regime && typeClient === 'PARTICULIER') throw new SaisieContratRecurrentInvalide(REFUS_REGIME_PARTICULIER);
  return regime;
}

// Location de matériel en propre (lot K-6c ; locationMateriel.ts) : un booléen, vrai seulement pour un abonnement ; absent à
// la création, faux. Relue à la modification seulement si la clé est envoyée.
export function lireLocationMateriel(value: unknown, type: string): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') throw new SaisieContratRecurrentInvalide(REFUS_LOCATION_MATERIEL_VALEUR);
  if (value && type !== 'ABONNEMENT') throw new SaisieContratRecurrentInvalide(REFUS_LOCATION_MATERIEL_TYPE);
  return value;
}

// Remise pour paiement d'avance saisie (correctif des montants du 05-12-2026) : vide (absente, null ou chaîne vide) veut
// dire « sans remise » ; sinon un pourcentage, deux décimales au plus, d'au moins 0 et de moins de 100 (CHECK en base).
export function lireTauxRemise(value: unknown): number | null {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return null;
  const taux = nombreDecimalNonNegatif(value, 2, true);
  if (taux === null || taux >= 100) throw new SaisieContratRecurrentInvalide(REFUS_TAUX_REMISE);
  return taux;
}

// Saisie de la création. Aucune valeur par défaut (réponse de Nelson du 28-11-2026, « pas de valeurs par
// defaut ») : la périodicité, le terme et la durée d'engagement sont exigés ; une durée vide (null) dit
// « sans engagement », et doit être écrite. Avec un engagement, la reconduction tacite est choisie (oui ou
// non) ; sans engagement, le contrat court jusqu'à sa résiliation et n'en a pas (réponse du 28-11-2026 à la
// question 7). Les bornes de l'engagement viennent des paramètres de la société.
// Remise pour paiement d'avance (correctif des montants) : seulement sur un contrat remisable (abonnement à échoir facturé
// par trimestre, semestre ou année) ; le formulaire la préremplit et envoie toujours la clé `tauxRemise`. Un appel qui
// l'omet reçoit, pour un contrat remisable, le taux de la société pour sa périodicité (« Ils préremplissent le contrat à
// sa création » ; comme le taux d'acompte d'un devis, mais une remise envoyée vide veut dire « sans remise »).
// Taux d'augmentation annuelle (lot K-4a ; réponse de Nelson du 21-12-2026, « Copié sur chaque contrat ») : sur un
// abonnement, le formulaire le préremplit depuis les paramètres et envoie toujours la clé ; un appel qui l'omet reçoit le
// taux de la société. Toujours renseigné (0 : aucune augmentation). Vide sur un contrat de maintenance : un taux envoyé est
// refusé.
// Options du cycle de vie (lot K-3a-1) : le préavis est exigé ; avec une reconduction tacite, sa durée l'est aussi, et elle est
// refusée sans. Le régime du client se lit dans la route, une fois le client trouvé (`lireRegimeConsommateur`).
export function lireSaisieCreation(body: Record<string, unknown>, reglages: ReglagesOptionsContrat) {
  const type = String(body.type ?? '');
  if (!(TYPES_CONTRAT_RECURRENT as readonly string[]).includes(type)) throw new SaisieContratRecurrentInvalide('Le type du contrat doit être « Abonnement », « Maintenance » ou « Location financée ».');
  const libelle = lireLibelle(body.libelle);
  const dateDebut = dateIsoStricte(body.dateDebut);
  if (!dateDebut) throw new SaisieContratRecurrentInvalide('La date de début doit être valide au format JJ-MM-AAAA.');
  const dateSignature = lireDateSignature(body.dateSignature);
  const locationMateriel = lireLocationMateriel(body.locationMateriel, type);
  return { type, libelle, dateDebut, dateSignature, locationMateriel, ...lireOptionsContrat(body, type, reglages) };
}

// Options de facturation et du cycle de vie d'un contrat d'un type donné, lues comme à sa création (ci-dessus) : périodicité,
// terme, engagement, reconduction et sa durée, préavis, remise pour paiement d'avance et taux d'augmentation. Aussi lues
// pour l'abonnement porté par un devis (lot K-5a-1, devis/abonnement.ts ; réponse de Nelson du 24-12-2026, « Tout sur le
// devis, signé »), avec les mêmes refus et les mêmes valeurs préremplies.
export type ReglagesOptionsContrat = Bornes & RemisesSociete & { tauxAugmentationAbonnements: number };
export function lireOptionsContrat(body: Record<string, unknown>, type: string, reglages: ReglagesOptionsContrat) {
  const bornes = reglages;
  const periodiciteFacturationMois = lirePeriodicite(body.periodiciteFacturationMois);
  const terme = lireTerme(body.terme);
  if (!aLaCle(body, 'dureeEngagementMois')) throw new SaisieContratRecurrentInvalide('Indiquez la durée d’engagement, ou aucune pour un contrat sans engagement.');
  const dureeEngagementMois = lireDureeEngagement(body.dureeEngagementMois, bornes);
  let reconductionTacite: boolean | null = null;
  if (dureeEngagementMois !== null) {
    if (typeof body.reconductionTacite !== 'boolean') throw new SaisieContratRecurrentInvalide(REFUS_RECONDUCTION_EXIGEE);
    reconductionTacite = body.reconductionTacite;
  } else if (body.reconductionTacite !== undefined && body.reconductionTacite !== null) {
    throw new SaisieContratRecurrentInvalide(REFUS_RECONDUCTION_SANS_ENGAGEMENT);
  }
  let dureeReconductionMois: number | null = null;
  if (reconductionTacite === true) dureeReconductionMois = lireDureeReconduction(body.dureeReconductionMois, bornes);
  else if (body.dureeReconductionMois !== undefined && body.dureeReconductionMois !== null) {
    throw new SaisieContratRecurrentInvalide(REFUS_DUREE_RECONDUCTION_SANS_RECONDUCTION);
  }
  const preavisMois = lirePreavis(body.preavisMois, bornes);
  const remisable = contratRemisable({ type, terme, periodiciteFacturationMois });
  let tauxRemise: number | null;
  if (aLaCle(body, 'tauxRemise')) {
    tauxRemise = lireTauxRemise(body.tauxRemise);
    if (tauxRemise !== null && !remisable) throw new SaisieContratRecurrentInvalide(REFUS_REMISE_NON_REMISABLE);
  } else {
    tauxRemise = remisable ? tauxRemiseSociete(reglages, periodiciteFacturationMois) : null;
  }
  let tauxAugmentation: number | null = null;
  if (type === 'ABONNEMENT') {
    if (aLaCle(body, 'tauxAugmentation')) {
      tauxAugmentation = lireTauxAugmentation(body.tauxAugmentation);
      if (tauxAugmentation === null) throw new SaisieContratRecurrentInvalide(REFUS_TAUX_AUGMENTATION);
    } else {
      tauxAugmentation = reglages.tauxAugmentationAbonnements;
    }
  } else if (body.tauxAugmentation !== undefined && body.tauxAugmentation !== null && !(typeof body.tauxAugmentation === 'string' && body.tauxAugmentation.trim() === '')) {
    throw new SaisieContratRecurrentInvalide(REFUS_TAUX_AUGMENTATION_MAINTENANCE);
  }
  return { periodiciteFacturationMois, terme, dureeEngagementMois, reconductionTacite, tauxRemise, tauxAugmentation, dureeReconductionMois, preavisMois };
}

// Ce qui reste figé après la création (déclencheur contrat_recurrent_fige) : une demande qui le touche est
// refusée en clair, plutôt qu'ignorée.
export const CHAMPS_FIGES = ['clientId', 'type', 'dateDebut', 'financeurId'] as const;

// Modification : libellé, date de signature et options de facturation (réponse de Nelson du 28-11-2026 à la
// question 12, « A » : modifiables, avec un motif, tant qu'aucune facture n'est émise sur le contrat ; depuis
// K-1b-1, lecture plus stricte, appliquée sans réponse à K-1b Q6 b (option A) : tant qu'aucune facture
// d'échéance n'existe, brouillon compris, garde de routes.ts et de la base). Seuls
// les champs envoyés changent ; l'engagement et la reconduction restent cohérents avec l'état résultant :
// passer à « sans engagement » retire la reconduction (elle n'a plus d'objet), passer d'aucun engagement à
// un engagement exige de la choisir, et la choisir sans engagement est refusé. Aucune valeur par défaut.
// Remise pour paiement d'avance (correctif des montants) : modifiable, seulement sur un contrat remisable après la
// modification. Quand la périodicité ou le terme d'un abonnement change, elle est exigée (400 sans la clé) si le contrat
// est remisable après le changement, qu'il le soit déjà ou le devienne (lecture retenue, la plus restrictive : le taux de
// la société ne préremplit que la création) ; sinon elle est vidée (le formulaire envoie vide ; une valeur est refusée).
// Options du cycle de vie (lot K-3a-1), avec les mêmes règles : le préavis envoyé est relu (il ne redevient pas vide) ; la
// durée de reconduction suit la reconduction résultante : exigée quand elle devient tacite, gardée quand elle le reste, vidée
// quand elle ne l'est plus (une durée envoyée est alors refusée) ; le régime envoyé est relu selon le type du client
// (`typeClient`, lu par la route seulement dans ce cas).
type ContratModifie = {
  type: string; periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null; reconductionTacite: boolean | null;
  dureeReconductionMois: number | null;
};
export function lireModification(body: Record<string, unknown>, actuel: ContratModifie, bornes: Bornes, typeClient: string | null = null) {
  const donnees: {
    libelle?: string; dateSignature?: string | null; periodiciteFacturationMois?: number; terme?: string;
    dureeEngagementMois?: number | null; reconductionTacite?: boolean | null; tauxRemise?: number | null;
    preavisMois?: number; dureeReconductionMois?: number | null; regimeConsommateur?: boolean; locationMateriel?: boolean;
  } = {};
  if (aLaCle(body, 'libelle')) donnees.libelle = lireLibelle(body.libelle);
  if (aLaCle(body, 'dateSignature')) donnees.dateSignature = lireDateSignature(body.dateSignature);
  if (aLaCle(body, 'periodiciteFacturationMois')) donnees.periodiciteFacturationMois = lirePeriodicite(body.periodiciteFacturationMois);
  if (aLaCle(body, 'terme')) donnees.terme = lireTerme(body.terme);
  const engagementEnvoye = aLaCle(body, 'dureeEngagementMois');
  const reconductionEnvoyee = aLaCle(body, 'reconductionTacite');
  if (engagementEnvoye || reconductionEnvoyee) {
    const duree = engagementEnvoye ? lireDureeEngagement(body.dureeEngagementMois, bornes) : actuel.dureeEngagementMois;
    if (duree === null) {
      if (reconductionEnvoyee && body.reconductionTacite !== null) throw new SaisieContratRecurrentInvalide(REFUS_RECONDUCTION_SANS_ENGAGEMENT);
      donnees.dureeEngagementMois = null;
      donnees.reconductionTacite = null;
    } else {
      let reconduction: boolean | null;
      if (reconductionEnvoyee) {
        if (typeof body.reconductionTacite !== 'boolean') throw new SaisieContratRecurrentInvalide(REFUS_RECONDUCTION_EXIGEE);
        reconduction = body.reconductionTacite;
      } else {
        reconduction = actuel.reconductionTacite;
        if (reconduction === null) throw new SaisieContratRecurrentInvalide(REFUS_RECONDUCTION_EXIGEE);
      }
      donnees.dureeEngagementMois = duree;
      donnees.reconductionTacite = reconduction;
    }
  }
  const reconductionApres = donnees.reconductionTacite !== undefined ? donnees.reconductionTacite : actuel.reconductionTacite;
  const dureeReconductionEnvoyee = aLaCle(body, 'dureeReconductionMois');
  if (reconductionApres === true) {
    if (dureeReconductionEnvoyee) donnees.dureeReconductionMois = lireDureeReconduction(body.dureeReconductionMois, bornes);
    else if (actuel.reconductionTacite !== true) throw new SaisieContratRecurrentInvalide(REFUS_DUREE_RECONDUCTION_EXIGEE);
  } else {
    if (dureeReconductionEnvoyee && body.dureeReconductionMois !== null) throw new SaisieContratRecurrentInvalide(REFUS_DUREE_RECONDUCTION_SANS_RECONDUCTION);
    if (dureeReconductionEnvoyee || actuel.dureeReconductionMois !== null) donnees.dureeReconductionMois = null;
  }
  if (aLaCle(body, 'preavisMois')) donnees.preavisMois = lirePreavis(body.preavisMois, bornes);
  if (aLaCle(body, 'regimeConsommateur')) donnees.regimeConsommateur = lireRegimeConsommateur(body, typeClient ?? '');
  // Location de matériel en propre (lot K-6c) : figée, comme les autres options, dès qu'une facture d'échéance existe.
  if (aLaCle(body, 'locationMateriel')) donnees.locationMateriel = lireLocationMateriel(body.locationMateriel, actuel.type);
  const periodicite = donnees.periodiciteFacturationMois ?? actuel.periodiciteFacturationMois;
  const terme = donnees.terme ?? actuel.terme;
  const changement = periodicite !== actuel.periodiciteFacturationMois || terme !== actuel.terme;
  const remisable = contratRemisable({ type: actuel.type, terme, periodiciteFacturationMois: periodicite });
  if (aLaCle(body, 'tauxRemise')) {
    const taux = lireTauxRemise(body.tauxRemise);
    if (taux !== null && !remisable) throw new SaisieContratRecurrentInvalide(REFUS_REMISE_NON_REMISABLE);
    donnees.tauxRemise = taux;
  } else if (changement && actuel.type === 'ABONNEMENT') {
    if (remisable) throw new SaisieContratRecurrentInvalide(REFUS_REMISE_EXIGEE);
    donnees.tauxRemise = null;
  }
  return donnees;
}

// Vrai si la périodicité ou le terme changent (R1 : refusé tant qu'une ligne porte un prix de période saisi à la main).
export const periodiciteOuTermeChange = (
  donnees: ReturnType<typeof lireModification>, contrat: { periodiciteFacturationMois: number; terme: string },
): boolean => (donnees.periodiciteFacturationMois !== undefined && donnees.periodiciteFacturationMois !== contrat.periodiciteFacturationMois)
  || (donnees.terme !== undefined && donnees.terme !== contrat.terme);

// Vrai si la modification ne change rien au contrat (champ par champ ; dates seules comparées en ISO).
export function modificationSansEffet(
  donnees: ReturnType<typeof lireModification>,
  contrat: {
    libelle: string; dateSignature: Date | null; periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null;
    reconductionTacite: boolean | null; tauxRemise: unknown; preavisMois: number | null; dureeReconductionMois: number | null;
    regimeConsommateur: boolean | null; locationMateriel: boolean;
  },
): boolean {
  const tauxEnPlace = contrat.tauxRemise === null || contrat.tauxRemise === undefined ? null : Number(String(contrat.tauxRemise));
  return (donnees.libelle === undefined || donnees.libelle === contrat.libelle)
    && (donnees.dateSignature === undefined || donnees.dateSignature === (contrat.dateSignature?.toISOString() ?? null))
    && (donnees.periodiciteFacturationMois === undefined || donnees.periodiciteFacturationMois === contrat.periodiciteFacturationMois)
    && (donnees.terme === undefined || donnees.terme === contrat.terme)
    && (donnees.dureeEngagementMois === undefined || donnees.dureeEngagementMois === contrat.dureeEngagementMois)
    && (donnees.reconductionTacite === undefined || donnees.reconductionTacite === contrat.reconductionTacite)
    && (donnees.tauxRemise === undefined || donnees.tauxRemise === tauxEnPlace)
    && (donnees.preavisMois === undefined || donnees.preavisMois === contrat.preavisMois)
    && (donnees.dureeReconductionMois === undefined || donnees.dureeReconductionMois === contrat.dureeReconductionMois)
    && (donnees.regimeConsommateur === undefined || donnees.regimeConsommateur === contrat.regimeConsommateur)
    && (donnees.locationMateriel === undefined || donnees.locationMateriel === contrat.locationMateriel);
}

export type ActionContratRecurrent = 'CREATION' | 'MODIFICATION' | 'CLOTURE' | 'ANNULATION' | 'RATTACHEMENT_MAINTENANCE' | 'DETACHEMENT_MAINTENANCE' | 'AJOUT_LIGNE' | 'CLOTURE_LIGNE'
  | 'MODIFICATION_TAUX_AUGMENTATION' | 'AUGMENTATION_LIGNE' | 'RESILIATION' | 'ANNULATION_RESILIATION' | 'CORRECTION_RESILIATION'
  | 'CHANGEMENT_COMMERCIAL' | 'REMPLACEMENT' | 'CORRECTION_TEXTE_LIGNE';

// Journal des chantiers, interventions et contrats (ajout seul, horodaté par la base), cible propre :
// chaque écriture du registre y entre dans sa transaction (« sans la trace, le changement n'a pas lieu »,
// #181), avec son motif hors de la création (contrainte en base). Auteur : le compte en session ; sans requête (null), le
// compte système « Iris (automatique) », pour une augmentation posée par la tâche (K-4b).
export async function journaliserContratRecurrent(
  tx: Prisma.TransactionClient, req: AuthRequest | null, action: ActionContratRecurrent, contratId: string, avant: unknown, apres: unknown, motif?: string,
) {
  await tx.journalSaisieChantier.create({ data: {
    chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: contratId,
    cible: 'CONTRAT_RECURRENT', cibleId: contratId, action,
    ...auteurJournalSav(req),
    avant: avant === null ? Prisma.JsonNull : valeurJournal(avant) as Prisma.InputJsonValue,
    apres: valeurJournal(apres) as Prisma.InputJsonValue,
    motif: motif || null,
  } });
}

// Tous les parcours qui écrivent un contrat récurrent prennent ce verrou avant de relire son statut.
// Ordre des verrous : le contrat récurrent, puis le contrat de maintenance (aucun parcours ne prend
// l'ordre inverse).
export async function verrouillerContratRecurrent(tx: Prisma.TransactionClient, contratId: string) {
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${contratId} FOR UPDATE`);
}

// Jour civil de l'entreprise : la fin d'un échéancier ouvert, la clôture d'un contrat et la facture d'une échéance (date
// de facturation prévue, K-1b-1) se comparent à la date du jour. Partagé par routes.ts et facturation.ts.
export async function aujourdhuiSociete(db: Pick<Prisma.TransactionClient, 'companySettings'>): Promise<string> {
  const societe = await db.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
  return aujourdHuiEntreprise(societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
}
